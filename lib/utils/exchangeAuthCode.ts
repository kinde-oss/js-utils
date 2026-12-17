import {
  getActiveStorage,
  getInsecureStorage,
  refreshToken,
  RefreshTokenResult,
  StorageKeys,
  storageSettings,
} from "../main";
import { isCustomDomain } from ".";
import { clearRefreshTimer, setRefreshTimer } from "./refreshTimer";
import { isClient } from "./isClient";
import { readCallbackAuthenticationError } from "./stepUp/callback";
import {
  createTokenRequestDeadline,
  isTokenRequestTimeout,
  withTokenSessionLock,
} from "./tokenGeneration";

export const frameworkSettings: {
  framework: string;
  frameworkVersion: string;
  sdkVersion: string;
} = {
  framework: "",
  frameworkVersion: "",
  sdkVersion: "",
};

interface ExchangeAuthCodeParams {
  urlParams: URLSearchParams;
  domain: string;
  clientId: string;
  clientSecret?: string;
  redirectURL: string;
  autoRefresh?: boolean;
  onRefresh?: (data: RefreshTokenResult) => void;
}

type ExchangeAuthCodeResultSuccess = {
  success: true;
  error?: never;
  [StorageKeys.accessToken]?: string;
  [StorageKeys.idToken]?: string;
  [StorageKeys.refreshToken]?: string;
};

type ExchangeAuthCodeResultError = {
  success: false;
  error: string;
  [StorageKeys.accessToken]?: never;
  [StorageKeys.idToken]?: never;
  [StorageKeys.refreshToken]?: never;
};

type ExchangeAuthCodeResult =
  ExchangeAuthCodeResultSuccess | ExchangeAuthCodeResultError;

const isTokenValue = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

const clearTempStore = async () => {
  const activeStorage = getInsecureStorage();

  await activeStorage?.removeItems(
    StorageKeys.state,
    StorageKeys.nonce,
    StorageKeys.codeVerifier,
    StorageKeys.stepUpAcr,
    StorageKeys.stepUpMaxAge,
  );
};

export const generateKindeSDKHeader = (): string => {
  return `${frameworkSettings.framework}/${frameworkSettings.sdkVersion}/${frameworkSettings.frameworkVersion}/Javascript`;
};

export const exchangeAuthCode = async ({
  urlParams,
  domain,
  clientId,
  clientSecret,
  redirectURL,
  autoRefresh = false,
  onRefresh,
}: ExchangeAuthCodeParams): Promise<ExchangeAuthCodeResult> =>
  withTokenSessionLock(async (): Promise<ExchangeAuthCodeResult> => {
    const callbackAuth = await readCallbackAuthenticationError(urlParams);
    if (callbackAuth.outcome === "reject") {
      return {
        success: false,
        error: callbackAuth.message,
      };
    }
    if (callbackAuth.outcome === "error") {
      await clearTempStore();
      throw callbackAuth.error;
    }

    const state = urlParams.get("state");
    const code = urlParams.get("code");

    if (!state || !code) {
      console.error("Invalid state or code");
      return {
        success: false,
        error: "Invalid state or code",
      };
    }

    const activeStorage = getInsecureStorage();
    if (!activeStorage) {
      console.error("No active storage found");
      return {
        success: false,
        error: `Authentication storage is not initialized`,
      };
    }

    // warn if framework and version has not been set
    if (!frameworkSettings.framework || !frameworkSettings.frameworkVersion) {
      console.warn(
        "Framework and version not set. Please set the framework and version in the config object",
      );
    }

    const storedState = await activeStorage.getSessionItem(StorageKeys.state);
    if (state !== storedState) {
      console.error("Invalid state");
      return {
        success: false,
        error: `Invalid state; supplied ${state}, expected ${storedState}`,
      };
    }

    const codeVerifier = (await activeStorage.getSessionItem(
      StorageKeys.codeVerifier,
    )) as string;
    if (codeVerifier === null) {
      console.error("Code verifier not found");
      return {
        success: false,
        error: "Code verifier not found",
      };
    }

    const headers: {
      "Content-type": string;
      "Kinde-SDK"?: string;
    } = {
      "Content-type": "application/x-www-form-urlencoded; charset=UTF-8",
    };

    if (frameworkSettings.framework) {
      headers["Kinde-SDK"] = generateKindeSDKHeader();
    }

    const credentialsHeader: Partial<RequestInit> =
      !storageSettings.useInsecureForRefreshToken && isCustomDomain(domain)
        ? {
            credentials: "include",
          }
        : {};

    const body = new URLSearchParams({
      client_id: clientId,
      code,
      code_verifier: codeVerifier,
      grant_type: "authorization_code",
      redirect_uri: redirectURL,
    });

    if (clientSecret) {
      body.append("client_secret", clientSecret);
    }

    const fetchOptions: RequestInit = {
      method: "POST",
      ...credentialsHeader,
      headers: new Headers(headers),
      body,
    };

    clearRefreshTimer();
    const deadline = createTokenRequestDeadline();
    let data: {
      access_token: string;
      id_token: string;
      refresh_token: string;
      expires_in: number;
    };
    try {
      let response: Response;
      try {
        response = await deadline.readBody(() =>
          fetch(`${domain}/oauth2/token`, {
            ...fetchOptions,
            signal: deadline.signal,
          }),
        );
        if (!response.ok) {
          const errorText = await deadline.readBody(() => response.text());
          deadline.assertWithinDeadline();
          console.error("Token exchange failed:", response.status, errorText);
          return {
            success: false,
            error: `Token exchange failed: ${response.status} - ${errorText}`,
          };
        }
      } catch (error) {
        await clearTempStore();
        console.error("Token exchange failed:", error);
        return {
          success: false,
          error: `Token exchange failed: ${error}`,
        };
      }

      try {
        data = await deadline.readBody(() => response.json());
        deadline.assertWithinDeadline();
      } catch (error) {
        if (!isTokenRequestTimeout(error)) {
          throw error;
        }
        await clearTempStore();
        console.error("Token exchange failed:", error);
        return {
          success: false,
          error: `Token exchange failed: ${error}`,
        };
      }
    } finally {
      // Cancel the deadline before any token write.
      deadline.settle();
    }

    // A token the response omits is removed rather than written as
    // `undefined`, which some stores persist as the string "undefined".
    const tokens = [
      [StorageKeys.accessToken, data.access_token],
      [StorageKeys.idToken, data.id_token],
      [StorageKeys.refreshToken, data.refresh_token],
    ] as const;
    const receivedTokens: Partial<Record<StorageKeys, string>> = {};
    const missingTokens: StorageKeys[] = [];
    for (const [key, value] of tokens) {
      if (isTokenValue(value)) {
        receivedTokens[key] = value;
      } else {
        missingTokens.push(key);
      }
    }

    const secureStore = getActiveStorage();
    try {
      if (secureStore) {
        await secureStore.setItems(receivedTokens);
        for (const key of missingTokens) {
          await secureStore.removeSessionItem(key);
        }
      }
      if (
        storageSettings.useInsecureForRefreshToken ||
        !isCustomDomain(domain)
      ) {
        if (isTokenValue(data.refresh_token)) {
          await activeStorage.setSessionItem(
            StorageKeys.refreshToken,
            data.refresh_token,
          );
        } else {
          await activeStorage.removeSessionItem(StorageKeys.refreshToken);
        }
      }
    } catch (error) {
      console.error("Failed to persist tokens to secure storage:", error);
      return {
        success: false,
        error: `Failed to persist tokens: ${error}`,
      };
    }

    // Without an access token there is nothing to keep fresh.
    if (autoRefresh && isTokenValue(data.access_token)) {
      setRefreshTimer(data.expires_in, async () => {
        refreshToken({ domain, clientId, clientSecret, onRefresh });
      });
    }

    await clearTempStore();

    // Clear all url params
    const cleanUrl = (url: URL): URL => {
      url.search = "";
      return url;
    };

    if (isClient()) {
      const url = cleanUrl(new URL(window.location.toString()));
      // Replace current state and clear forward history
      window.history.replaceState(window.history.state, "", url);
    }
    if (!data.access_token || !data.id_token || !data.refresh_token) {
      return {
        success: false,
        error: "No access token received",
      };
    }

    return {
      success: true,
      [StorageKeys.accessToken]: data.access_token,
      [StorageKeys.idToken]: data.id_token,
      [StorageKeys.refreshToken]: data.refresh_token,
    };
  });
