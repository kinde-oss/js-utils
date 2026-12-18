import { StorageKeys } from "../sessionManager";
import { IssuerRouteTypes, LoginOptions, PromptTypes } from "../types";
import { base64UrlEncode } from "./base64UrlEncode";
import { generateSecureRandomString } from "./generateRandomString";
import { mapLoginMethodParamsForUrl } from "./mapLoginMethodParamsForUrl";
import { rememberStepUpRequest } from "./stepUp/params";
import { snakeToCamelCase } from "./snakeToCamelCase";
import { getInsecureStorage } from "./token";

const whiteListedProperties = [
  // UTM tags
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",

  // Google Ads smart campaign tracking
  "gclid",
  "click_id",
  "hsa_acc",
  "hsa_cam",
  "hsa_grp",
  "hsa_ad",
  "hsa_src",
  "hsa_tgt",
  "hsa_kw",
  "hsa_mt",
  "hsa_net",
  "hsa_ver",

  // Marketing category
  "match_type",
  "keyword",
  "device",
  "ad_group_id",
  "campaign_id",
  "creative",
  "network",
  "ad_position",
  "fbclid",
  "li_fat_id",
  "msclkid",
  "twclid",
  "ttclid",
];

interface generateAuthUrlConfig {
  disableUrlSanitization: boolean;
}

/**
 * Merges the parameters encoded in `reauthState` over `loginOptions` and
 * removes `reauthState`. Options without one are returned unchanged.
 */
export const applyReauthState = <T extends LoginOptions>(
  loginOptions: T,
): T => {
  if (!loginOptions.reauthState) {
    return loginOptions;
  }
  try {
    const decodedReauthParams: LoginOptions = snakeToCamelCase<LoginOptions>(
      JSON.parse(atob(loginOptions.reauthState)),
    );
    const merged = {
      ...loginOptions,
      ...decodedReauthParams,
    };
    delete merged.reauthState;
    return merged;
  } catch (ex: unknown) {
    const errorDescription = ex instanceof Error ? ex.message : "Unknown error";
    throw new Error(`Error handling reauth state: ${errorDescription}`, {
      cause: ex,
    });
  }
};

/**
 *
 * @param options
 * @param type
 * @returns URL to redirect to
 */
export const generateAuthUrl = async (
  domain: string,
  type: IssuerRouteTypes = IssuerRouteTypes.login,
  loginOptions: LoginOptions,
  config?: generateAuthUrlConfig,
): Promise<{
  url: URL;
  state: string;
  nonce: string;
  codeChallenge: string;
  codeVerifier: string;
}> => {
  const authPath = `${domain}/oauth2/auth`;
  const activeStorage = getInsecureStorage();

  loginOptions = applyReauthState(loginOptions);

  if (!loginOptions.clientId) {
    throw new Error(`Error generating auth URL: Client ID missing`);
  }

  const mappedParams = mapLoginMethodParamsForUrl(
    loginOptions,
    config?.disableUrlSanitization,
  );
  await rememberStepUpRequest(activeStorage, mappedParams);

  const searchParams: Record<string, string> = {
    client_id: loginOptions.clientId,
    response_type: loginOptions.responseType || "code",
    ...mappedParams,
  };

  if (!loginOptions.state) {
    loginOptions.state = generateSecureRandomString(32);
  }
  if (activeStorage) {
    await activeStorage.setSessionItem(StorageKeys.state, loginOptions.state);
  }
  searchParams["state"] = loginOptions.state;

  if (!loginOptions.nonce) {
    loginOptions.nonce = generateSecureRandomString(16);
  }
  searchParams["nonce"] = loginOptions.nonce;
  if (activeStorage) {
    await activeStorage.setSessionItem(StorageKeys.nonce, loginOptions.nonce);
  }

  let returnCodeVerifier = "";
  if (loginOptions.codeChallenge) {
    searchParams["code_challenge"] = loginOptions.codeChallenge;
  } else {
    const { codeVerifier, codeChallenge } = await generatePKCEPair();
    returnCodeVerifier = codeVerifier;
    if (activeStorage) {
      await activeStorage.setSessionItem(
        StorageKeys.codeVerifier,
        codeVerifier,
      );
    }
    searchParams["code_challenge"] = codeChallenge;
  }
  searchParams["code_challenge_method"] = "S256";

  if (loginOptions.codeChallengeMethod) {
    searchParams["code_challenge_method"] = loginOptions.codeChallengeMethod;
  }

  if (!loginOptions.prompt && type === IssuerRouteTypes.register) {
    searchParams["prompt"] = PromptTypes.create;
  }

  if (loginOptions.properties) {
    Object.keys(loginOptions.properties).forEach((key) => {
      if (!whiteListedProperties.includes(key)) {
        console.warn("Unsupported Property for url generation: ", key);
        return;
      }
      const value = loginOptions.properties?.[key];
      if (value !== undefined) {
        searchParams[key] = value;
      }
    });
  }

  const queryString = new URLSearchParams(searchParams).toString();

  return {
    url: new URL(`${authPath}?${queryString}`),
    state: searchParams["state"],
    nonce: searchParams["nonce"],
    codeChallenge: searchParams["code_challenge"],
    codeVerifier: returnCodeVerifier,
  };
};

export async function generatePKCEPair(): Promise<{
  codeVerifier: string;
  codeChallenge: string;
}> {
  const codeVerifier = generateSecureRandomString(52);
  const subtle = globalThis.crypto?.subtle;
  if (typeof subtle?.digest !== "function") {
    throw new Error("Generating a PKCE challenge requires SHA-256.");
  }
  const data = new TextEncoder().encode(codeVerifier);
  const hashed = await subtle.digest("SHA-256", data);
  return {
    codeVerifier,
    codeChallenge: base64UrlEncode(hashed),
  };
}
