import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { exchangeAuthCode } from ".";
import { LoginRequiredError, readCallbackAuthenticationError } from "./stepUp";
import { refreshToken } from "./token";
import { LocalStorage, MemoryStorage, StorageKeys } from "../sessionManager";
import {
  setActiveStorage,
  clearActiveStorage,
  clearInsecureStorage,
} from "./token";
import createFetchMock from "vitest-fetch-mock";
import { frameworkSettings } from "./exchangeAuthCode";
import * as refreshTokenTimer from "./refreshTimer";
import * as main from "../main";
import { TOKEN_REQUEST_TIMEOUT_MS } from "./tokenGeneration";

const fetchMock = createFetchMock(vi);

describe("exchangeAuthCode", () => {
  const mockStorage = {
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    getSessionItem: vi.fn(),
    setSessionItem: vi.fn(),
    removeSessionItem: vi.fn(),
    destroySession: vi.fn(),
    setItems: vi.fn(),
  };

  beforeEach(() => {
    fetchMock.enableMocks();
    vi.spyOn(refreshTokenTimer, "setRefreshTimer");
    vi.spyOn(main, "refreshToken");
    vi.useFakeTimers();
    main.storageSettings.useInsecureForRefreshToken = false;
    main.clearInsecureStorage();
  });

  afterEach(() => {
    fetchMock.resetMocks();
    vi.useRealTimers();
  });

  it("missing state param", async () => {
    const urlParams = new URLSearchParams();
    urlParams.append("code", "test");

    const result = await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    expect(result).toStrictEqual({
      success: false,
      error: "Invalid state or code",
    });
  });

  it("missing code param", async () => {
    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");

    const result = await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    expect(result).toStrictEqual({
      success: false,
      error: "Invalid state or code",
    });
  });

  it("missing active storage", async () => {
    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");

    expect(
      await exchangeAuthCode({
        urlParams,
        domain: "http://test.kinde.com",
        clientId: "test",
        redirectURL: "http://test.kinde.coma",
      }),
    ).toStrictEqual({
      error: "Authentication storage is not initialized",
      success: false,
    });
  });

  it("state mismatch", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);

    await store.setItems({
      [StorageKeys.state]: "storedState",
    });

    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");

    const result = await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    expect(result).toStrictEqual({
      success: false,
      error: "Invalid state; supplied test, expected storedState",
    });
  });

  it("should exchange tokens, set storage and clear temp values", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);

    const state = "state";

    await store.setItems({
      [StorageKeys.state]: state,
      [StorageKeys.codeVerifier]: "verifier",
    });

    const input = "hello";

    const urlParams = new URLSearchParams();
    urlParams.append("code", input);
    urlParams.append("state", state);
    urlParams.append("client_id", "test");

    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "access_token",
        refresh_token: "refresh_token",
        id_token: "id_token",
      }),
    );

    const result = await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });
    expect(result).toStrictEqual({
      accessToken: "access_token",
      refreshToken: "refresh_token",
      idToken: "id_token",
      success: true,
    });

    const postStoredState = await store.getSessionItem(StorageKeys.state);
    expect(postStoredState).toBeNull();
    const postCodeVerifier = await store.getSessionItem(
      StorageKeys.codeVerifier,
    );
    expect(postCodeVerifier).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("http://test.kinde.com/oauth2/token");
    expect(options).toMatchObject({
      method: "POST",
    });
    expect((options?.headers as Headers).get("Content-type")).toEqual(
      "application/x-www-form-urlencoded; charset=UTF-8",
    );
  });

  it("uses insecure storage for code verifier when storage setting applies", async () => {
    const store = new MemoryStorage();
    main.setInsecureStorage(store);

    const store2 = new MemoryStorage();
    const state = "state";

    await store.setItems({
      [StorageKeys.state]: state,
      [StorageKeys.codeVerifier]: "verifier",
    });

    const input = "hello";

    const urlParams = new URLSearchParams();
    urlParams.append("code", input);
    urlParams.append("state", state);
    urlParams.append("client_id", "test");

    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "access_token",
        refresh_token: "refresh_token",
        id_token: "id_token",
      }),
    );

    main.storageSettings.useInsecureForRefreshToken = true;

    const result = await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    expect(result).toStrictEqual({
      accessToken: "access_token",
      refreshToken: "refresh_token",
      idToken: "id_token",
      success: true,
    });

    const postCodeVerifier = await store.getSessionItem(
      StorageKeys.codeVerifier,
    );
    expect(postCodeVerifier).toBeNull();
    const insecureRefreshToken = await store2.getSessionItem(
      StorageKeys.refreshToken,
    );
    expect(insecureRefreshToken).toBeNull();
  });

  it("set the framework and version on header", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);

    const state = "state";

    await store.setItems({
      [StorageKeys.state]: state,
      [StorageKeys.codeVerifier]: "verifier",
    });

    frameworkSettings.framework = "Framework";
    frameworkSettings.frameworkVersion = "Version";
    frameworkSettings.sdkVersion = "SDKVersion";

    const input = "hello";

    const urlParams = new URLSearchParams();
    urlParams.append("code", input);
    urlParams.append("state", state);
    urlParams.append("client_id", "test");

    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "access_token",
        refresh_token: "refresh_token",
        id_token: "id_token",
        expires_in: 3600,
      }),
    );

    await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("http://test.kinde.com/oauth2/token");
    expect(options).toMatchObject({
      method: "POST",
    });
    expect((options?.headers as Headers).get("Kinde-SDK")).toEqual(
      "Framework/SDKVersion/Version/Javascript",
    );
  });

  it("should handle token exchange failure", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);

    const state = "state";

    await store.setItems({
      [StorageKeys.state]: state,
      [StorageKeys.codeVerifier]: "verifier",
    });

    const input = "hello";

    const urlParams = new URLSearchParams();
    urlParams.append("code", input);
    urlParams.append("state", state);
    urlParams.append("client_id", "test");

    fetchMock.mockOnce({ status: 500, ok: false, body: "error" });

    const result = await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    expect(result).toStrictEqual({
      success: false,
      error: "Token exchange failed: 500 - error",
    });
  });

  it("should set the refresh timer", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);

    const state = "state";

    await store.setItems({
      [StorageKeys.state]: state,
      [StorageKeys.codeVerifier]: "verifier",
    });

    frameworkSettings.framework = "Framework";
    frameworkSettings.frameworkVersion = "Version";

    const input = "hello";

    const urlParams = new URLSearchParams();
    urlParams.append("code", input);
    urlParams.append("state", state);
    urlParams.append("client_id", "test");

    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "access_token",
        refresh_token: "refresh_token",
        id_token: "id_token",
        expires_in: 3600,
      }),
    );

    await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
      autoRefresh: true,
    });

    expect(refreshTokenTimer.setRefreshTimer).toHaveBeenCalledOnce();
    expect(refreshTokenTimer.setRefreshTimer).toHaveBeenCalledWith(
      3600,
      expect.any(Function),
    );
    vi.advanceTimersByTime(3600 * 1000);
    expect(main.refreshToken).toHaveBeenCalledTimes(1);
  });

  it("should return error if state or code is missing", async () => {
    const urlParams = new URLSearchParams();
    const result = await exchangeAuthCode({
      urlParams,
      domain: "test.com",
      clientId: "test",
      redirectURL: "test.com",
    });

    expect(result).toEqual({
      success: false,
      error: "Invalid state or code",
    });
  });

  it("should return error if storage is not available", async () => {
    clearActiveStorage();
    clearInsecureStorage();
    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");

    const result = await exchangeAuthCode({
      urlParams,
      domain: "test.com",
      clientId: "test",
      redirectURL: "test.com",
    });

    expect(result).toEqual({
      success: false,
      error: "Authentication storage is not initialized",
    });
  });

  it("should return error if state is invalid", async () => {
    setActiveStorage(new MemoryStorage());
    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");
    mockStorage.getItem.mockReturnValue("different-state");

    const result = await exchangeAuthCode({
      urlParams,
      domain: "test.com",
      clientId: "test",
      redirectURL: "test.com",
    });

    expect(result).toEqual({
      success: false,
      error: "Invalid state; supplied test, expected null",
    });
  });

  it("should return error if code verifier is missing", async () => {
    const store = new MemoryStorage();
    await store.setSessionItem(StorageKeys.state, "test");
    setActiveStorage(store);

    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");

    const result = await exchangeAuthCode({
      urlParams,
      domain: "test.com",
      clientId: "test",
      redirectURL: "test.com",
    });

    expect(result).toEqual({
      success: false,
      error: "Code verifier not found",
    });
  });

  it("does not persist tokens when the exchange body arrives after the deadline", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.codeVerifier]: "verifier",
    });
    const setItems = vi.spyOn(store, "setItems");
    let resolveJson: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        Promise.resolve({
          ok: true,
          json: () =>
            new Promise((resolve) => {
              resolveJson = resolve;
            }),
        }) as Promise<Response>,
    );

    const pending = exchangeAuthCode({
      urlParams: new URLSearchParams({ code: "code", state: "state" }),
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });
    await vi.advanceTimersByTimeAsync(TOKEN_REQUEST_TIMEOUT_MS);
    resolveJson?.({
      access_token: "late-access",
      id_token: "late-id",
      refresh_token: "late-refresh",
    });

    await expect(pending).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining("Token request timed out"),
    });
    expect(setItems).not.toHaveBeenCalled();
    expect(await store.getSessionItem(StorageKeys.accessToken)).toBeNull();
  });

  it("should return error if fetch fails", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setSessionItem(StorageKeys.state, "test");
    await store.setSessionItem(StorageKeys.codeVerifier, "verifier");
    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");
    mockStorage.getItem.mockImplementation((key) => {
      if (key === StorageKeys.state) return "test";
      if (key === StorageKeys.codeVerifier) return "verifier";
      return null;
    });
    fetchMock.mockRejectOnce(new Error("Fetch failed"));

    await expect(
      exchangeAuthCode({
        urlParams,
        domain: "test.com",
        clientId: "test",
        redirectURL: "test.com",
      }),
    ).resolves.toEqual({
      error: "Token exchange failed: Error: Fetch failed",
      success: false,
    });
  });

  it("should return error if token response is invalid", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setSessionItem(StorageKeys.state, "test");
    await store.setSessionItem(StorageKeys.codeVerifier, "verifier");
    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");
    mockStorage.getItem.mockImplementation((key) => {
      if (key === StorageKeys.state) return "test";
      if (key === StorageKeys.codeVerifier) return "verifier";
      return null;
    });
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({}),
    } as Response);

    const result = await exchangeAuthCode({
      urlParams,
      domain: "test.com",
      clientId: "test",
      redirectURL: "test.com",
    });

    expect(result).toEqual({
      success: false,
      error: "No access token received",
    });
  });

  it("should handle client secret correctly", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setSessionItem(StorageKeys.state, "test");
    await store.setSessionItem(StorageKeys.codeVerifier, "verifier");
    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");
    mockStorage.getItem.mockImplementation((key) => {
      if (key === StorageKeys.state) return "test";
      if (key === StorageKeys.codeVerifier) return "verifier";
      return null;
    });
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({}),
    } as Response);

    await exchangeAuthCode({
      urlParams,
      domain: "test.com",
      clientId: "test",
      redirectURL: "test.com",
      clientSecret: "secret",
    });

    expect(global.fetch).toHaveBeenCalledWith(
      "test.com/oauth2/token",
      expect.objectContaining({
        body: expect.any(URLSearchParams),
      }),
    );

    const fetchCall = vi.mocked(global.fetch).mock.calls[0];
    const actualBody = fetchCall[1]?.body as URLSearchParams;

    expect(actualBody.get("client_id")).toBe("test");
    expect(actualBody.get("code")).toBe("test");
    expect(actualBody.get("code_verifier")).toBe("verifier");
    expect(actualBody.get("grant_type")).toBe("authorization_code");
    expect(actualBody.get("redirect_uri")).toBe("test.com");
    expect(actualBody.get("client_secret")).toBe("secret");
  });

  it("should handle auto refresh correctly", async () => {
    const store = new MemoryStorage();

    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "test",
      [StorageKeys.codeVerifier]: "verifier",
    });
    vi.spyOn(store, "setSessionItem");
    const urlParams = new URLSearchParams();
    urlParams.append("state", "test");
    urlParams.append("code", "test");
    mockStorage.getItem.mockImplementation((key) => {
      if (key === StorageKeys.state) return "test";
      if (key === StorageKeys.codeVerifier) return "verifier";
      return null;
    });

    vi.mocked(global.fetch).mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          access_token: "access",
          id_token: "id",
          refresh_token: "refresh",
        }),
    } as Response);

    const result = await exchangeAuthCode({
      urlParams,
      domain: "test.com",
      clientId: "test",
      redirectURL: "test.com",
      autoRefresh: true,
    });

    expect(result.success).toBe(true);
    expect(store.setSessionItem).toHaveBeenCalledWith(
      StorageKeys.refreshToken,
      "refresh",
    );
  });

  it("returns error when persisting tokens to secure storage fails", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);

    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.codeVerifier]: "verifier",
    });

    const urlParams = new URLSearchParams();
    urlParams.append("code", "hello");
    urlParams.append("state", "state");
    urlParams.append("client_id", "test");

    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "access_token",
        refresh_token: "refresh_token",
        id_token: "id_token",
      }),
    );

    const setItemsSpy = vi
      .spyOn(store, "setItems")
      .mockRejectedValue(new Error("Persist failed"));

    const result = await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    expect(setItemsSpy).toHaveBeenCalled();
    expect(result).toStrictEqual({
      success: false,
      error: expect.stringContaining(
        "Failed to persist tokens: Error: Persist failed",
      ),
    });
  });

  it("throws UnmetAuthenticationRequirementsError and does not retry or log in", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.codeVerifier]: "verifier",
      [StorageKeys.stepUpAcr]: "mfa",
      [StorageKeys.stepUpMaxAge]: "300",
    });

    const urlParams = new URLSearchParams({
      error: "unmet_authentication_requirements",
      error_description:
        "The requested authentication context could not be met",
      state: "state",
      code: "should-not-be-exchanged",
    });

    await expect(
      exchangeAuthCode({
        urlParams,
        domain: "http://test.kinde.com",
        clientId: "test",
        redirectURL: "http://test.kinde.com",
      }),
    ).rejects.toMatchObject({
      name: "UnmetAuthenticationRequirementsError",
      error: "unmet_authentication_requirements",
      errorDescription: "The requested authentication context could not be met",
      state: "state",
      acr: "mfa",
      maxAge: 300,
    });
    expect(await store.getSessionItem(StorageKeys.state)).toBeNull();
    expect(await store.getSessionItem(StorageKeys.codeVerifier)).toBeNull();
    expect(await store.getSessionItem(StorageKeys.stepUpAcr)).toBeNull();

    await expect(
      exchangeAuthCode({
        urlParams,
        domain: "http://test.kinde.com",
        clientId: "test",
        redirectURL: "http://test.kinde.com",
      }),
    ).resolves.toEqual({
      success: false,
      error: "Invalid state; supplied state, expected null",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(main.refreshToken).not.toHaveBeenCalled();
  });

  it("throws LoginRequiredError for login_required", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "state",
    });

    const urlParams = new URLSearchParams({
      error: "login_required",
      error_description: "Login required",
      state: "state",
    });

    await expect(
      exchangeAuthCode({
        urlParams,
        domain: "http://test.kinde.com",
        clientId: "test",
        redirectURL: "http://test.kinde.com",
      }),
    ).rejects.toBeInstanceOf(LoginRequiredError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not report a step-up error when state does not match", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "stored",
    });

    const urlParams = new URLSearchParams({
      error: "unmet_authentication_requirements",
      error_description: "nope",
      state: "other",
    });

    await expect(
      exchangeAuthCode({
        urlParams,
        domain: "http://test.kinde.com",
        clientId: "test",
        redirectURL: "http://test.kinde.com",
      }),
    ).resolves.toEqual({
      success: false,
      error: "Invalid state; supplied other, expected stored",
    });
  });

  it("keeps the existing result for other callback errors", async () => {
    const urlParams = new URLSearchParams({
      error: "access_denied",
      error_description: "User denied access",
    });

    await expect(
      exchangeAuthCode({
        urlParams,
        domain: "http://test.kinde.com",
        clientId: "test",
        redirectURL: "http://test.kinde.com",
      }),
    ).resolves.toEqual({
      success: false,
      error: "Invalid state or code",
    });
  });

  it("replaces access, ID, and refresh tokens after a step-up callback", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.codeVerifier]: "verifier",
      [StorageKeys.accessToken]: "old-access",
      [StorageKeys.idToken]: "old-id",
      [StorageKeys.refreshToken]: "old-refresh",
    });

    const urlParams = new URLSearchParams({
      code: "code",
      state: "state",
    });
    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "new-access",
        id_token: "new-id",
        refresh_token: "new-refresh",
        expires_in: 3600,
      }),
    );

    const result = await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    expect(result).toMatchObject({
      success: true,
      accessToken: "new-access",
      idToken: "new-id",
      refreshToken: "new-refresh",
    });
    expect(await store.getSessionItem(StorageKeys.accessToken)).toBe(
      "new-access",
    );
    expect(await store.getSessionItem(StorageKeys.idToken)).toBe("new-id");
    expect(await store.getSessionItem(StorageKeys.refreshToken)).toBe(
      "new-refresh",
    );
  });

  it("refreshes with the refresh token from the step-up", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.codeVerifier]: "verifier",
      [StorageKeys.refreshToken]: "old-refresh",
    });

    const urlParams = new URLSearchParams({
      code: "code",
      state: "state",
    });
    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "new-access",
        id_token: "new-id",
        refresh_token: "new-refresh",
        expires_in: 3600,
      }),
    );
    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "refreshed-access",
        id_token: "refreshed-id",
        refresh_token: "refreshed-refresh",
        expires_in: 3600,
      }),
    );

    await exchangeAuthCode({
      urlParams,
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });

    await refreshToken({
      domain: "http://test.kinde.com",
      clientId: "test",
    });

    const refreshCall = fetchMock.mock.calls[1];
    expect(String(refreshCall?.[1]?.body)).toContain(
      "refresh_token=new-refresh",
    );
    expect(String(refreshCall?.[1]?.body)).not.toContain("old-refresh");
  });

  it("does not let a refresh that started earlier overwrite step-up tokens", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.codeVerifier]: "verifier",
      [StorageKeys.refreshToken]: "old-refresh",
    });

    let finishRefresh: (response: Response) => void = () => {};
    let refreshFetching: () => void = () => {};
    const fetching = new Promise<void>((resolve) => {
      refreshFetching = resolve;
    });
    fetchMock.mockImplementationOnce(() => {
      refreshFetching();
      return new Promise<Response>((resolve) => {
        finishRefresh = resolve;
      });
    });
    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "step-up-access",
        id_token: "step-up-id",
        refresh_token: "step-up-refresh",
      }),
    );

    const pendingRefresh = refreshToken({
      domain: "http://test.kinde.com",
      clientId: "test",
    });
    await fetching;

    const pendingExchange = exchangeAuthCode({
      urlParams: new URLSearchParams({ code: "code", state: "state" }),
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    finishRefresh(
      new Response(
        JSON.stringify({
          access_token: "stale-access",
          id_token: "stale-id",
          refresh_token: "stale-refresh",
        }),
      ),
    );

    await expect(pendingRefresh).resolves.toMatchObject({
      success: true,
      accessToken: "stale-access",
      idToken: "stale-id",
      refreshToken: "stale-refresh",
    });
    await pendingExchange;
    expect(await store.getSessionItem(StorageKeys.accessToken)).toBe(
      "step-up-access",
    );
    expect(await store.getSessionItem(StorageKeys.idToken)).toBe("step-up-id");
    expect(await store.getSessionItem(StorageKeys.refreshToken)).toBe(
      "step-up-refresh",
    );
  });

  it("writes step-up tokens last when a refresh is already persisting", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.codeVerifier]: "verifier",
      [StorageKeys.refreshToken]: "old-refresh",
    });

    let enterWrite: () => void = () => {};
    const writing = new Promise<void>((resolve) => {
      enterWrite = resolve;
    });
    let releaseWrite: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    const write = store.setSessionItem.bind(store);
    vi.spyOn(store, "setSessionItem").mockImplementation(async (key, value) => {
      if (value === "stale-access") {
        enterWrite();
        await gate;
      }
      write(key, value);
    });

    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "stale-access",
        id_token: "stale-id",
        refresh_token: "stale-refresh",
      }),
    );
    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "step-up-access",
        id_token: "step-up-id",
        refresh_token: "step-up-refresh",
      }),
    );

    const refreshing = refreshToken({
      domain: "http://test.kinde.com",
      clientId: "test",
    });
    await writing;

    const exchanging = exchangeAuthCode({
      urlParams: new URLSearchParams({ code: "code", state: "state" }),
      domain: "http://test.kinde.com",
      clientId: "test",
      redirectURL: "http://test.kinde.com",
    });
    releaseWrite();
    await Promise.all([refreshing, exchanging]);

    expect(await store.getSessionItem(StorageKeys.accessToken)).toBe(
      "step-up-access",
    );
    expect(await store.getSessionItem(StorageKeys.idToken)).toBe("step-up-id");
    expect(await store.getSessionItem(StorageKeys.refreshToken)).toBe(
      "step-up-refresh",
    );
  });

  it("rejects a step-up callback when storage is not initialized", async () => {
    clearActiveStorage();
    clearInsecureStorage();

    await expect(
      readCallbackAuthenticationError(
        new URLSearchParams({
          error: "unmet_authentication_requirements",
          state: "state",
        }),
      ),
    ).resolves.toEqual({
      outcome: "reject",
      message: "Authentication storage is not initialized",
    });
  });

  it("uses an empty description when the callback omits error_description", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.stepUpMaxAge]: "nope",
    });

    await expect(
      readCallbackAuthenticationError(
        new URLSearchParams({
          error: "login_required",
          state: "state",
        }),
      ),
    ).resolves.toMatchObject({
      outcome: "error",
      error: expect.objectContaining({
        errorDescription: "",
        maxAge: null,
      }),
    });
  });
});

describe("exchangeAuthCode token persistence", () => {
  const setupCallback = async (
    store: MemoryStorage | LocalStorage,
  ): Promise<URLSearchParams> => {
    await store.setItems({
      [StorageKeys.state]: "state",
      [StorageKeys.codeVerifier]: "verifier",
    });
    return new URLSearchParams({ code: "code", state: "state" });
  };

  beforeEach(() => {
    fetchMock.enableMocks();
    vi.useFakeTimers();
    main.storageSettings.useInsecureForRefreshToken = false;
    main.clearInsecureStorage();
    clearActiveStorage();
  });

  afterEach(() => {
    fetchMock.resetMocks();
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearActiveStorage();
    main.clearInsecureStorage();
  });

  it("stores the tokens it receives and removes a stale refresh token when none is returned", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setSessionItem(StorageKeys.refreshToken, "stale-refresh");
    const urlParams = await setupCallback(store);
    fetchMock.mockResponseOnce(
      JSON.stringify({ access_token: "access", id_token: "id" }),
    );

    const result = await exchangeAuthCode({
      urlParams,
      domain: "https://auth.myapp.com",
      clientId: "test",
      redirectURL: "https://myapp.com",
    });

    // The returned contract is unchanged.
    expect(result).toEqual({
      success: false,
      error: "No access token received",
    });
    expect(await store.getSessionItem(StorageKeys.accessToken)).toBe("access");
    expect(await store.getSessionItem(StorageKeys.idToken)).toBe("id");
    expect(await store.getSessionItem(StorageKeys.refreshToken)).toBeNull();
  });

  it("removes a stale refresh token from insecure storage when none is returned", async () => {
    const secure = new MemoryStorage();
    const insecure = new MemoryStorage();
    setActiveStorage(secure);
    main.setInsecureStorage(insecure);
    await insecure.setSessionItem(StorageKeys.refreshToken, "stale-refresh");
    const urlParams = await setupCallback(insecure);
    fetchMock.mockResponseOnce(
      JSON.stringify({ access_token: "access", id_token: "id" }),
    );

    await exchangeAuthCode({
      urlParams,
      domain: "https://test.kinde.com",
      clientId: "test",
      redirectURL: "https://myapp.com",
    });

    expect(await insecure.getSessionItem(StorageKeys.refreshToken)).toBeNull();
    expect(await secure.getSessionItem(StorageKeys.refreshToken)).toBeNull();
    expect(await secure.getSessionItem(StorageKeys.accessToken)).toBe("access");
  });

  it("still stores a returned refresh token in insecure storage", async () => {
    const secure = new MemoryStorage();
    const insecure = new MemoryStorage();
    setActiveStorage(secure);
    main.setInsecureStorage(insecure);
    const urlParams = await setupCallback(insecure);
    fetchMock.mockResponseOnce(
      JSON.stringify({
        access_token: "access",
        id_token: "id",
        refresh_token: "refresh",
      }),
    );

    const result = await exchangeAuthCode({
      urlParams,
      domain: "https://test.kinde.com",
      clientId: "test",
      redirectURL: "https://myapp.com",
    });

    expect(result.success).toBe(true);
    expect(await insecure.getSessionItem(StorageKeys.refreshToken)).toBe(
      "refresh",
    );
    expect(await secure.getSessionItem(StorageKeys.refreshToken)).toBe(
      "refresh",
    );
  });

  it('never writes the string "undefined" into localStorage', async () => {
    localStorage.clear();
    const store = new LocalStorage();
    setActiveStorage(store);
    const urlParams = await setupCallback(store);
    fetchMock.mockResponseOnce(JSON.stringify({ access_token: "access" }));

    await exchangeAuthCode({
      urlParams,
      domain: "https://auth.myapp.com",
      clientId: "test",
      redirectURL: "https://myapp.com",
    });

    expect(await store.getSessionItem(StorageKeys.accessToken)).toBe("access");
    expect(await store.getSessionItem(StorageKeys.idToken)).toBeNull();
    expect(await store.getSessionItem(StorageKeys.refreshToken)).toBeNull();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      expect(localStorage.getItem(key)).not.toBe("undefined");
    }
    localStorage.clear();
  });

  it("does not start the refresh timer when no access token is returned", async () => {
    const timerSpy = vi.spyOn(refreshTokenTimer, "setRefreshTimer");
    const store = new MemoryStorage();
    setActiveStorage(store);
    await store.setSessionItem(StorageKeys.accessToken, "old-access");
    const urlParams = await setupCallback(store);
    fetchMock.mockResponseOnce(
      JSON.stringify({ refresh_token: "refresh", expires_in: 3600 }),
    );

    const result = await exchangeAuthCode({
      urlParams,
      domain: "https://auth.myapp.com",
      clientId: "test",
      redirectURL: "https://myapp.com",
      autoRefresh: true,
    });

    expect(result).toEqual({
      success: false,
      error: "No access token received",
    });
    expect(timerSpy).not.toHaveBeenCalled();
    expect(await store.getSessionItem(StorageKeys.accessToken)).toBeNull();
    // Temp values are still cleared as before.
    expect(await store.getSessionItem(StorageKeys.state)).toBeNull();
    expect(await store.getSessionItem(StorageKeys.codeVerifier)).toBeNull();
  });

  it.each([
    ["with a client secret", "secret"],
    ["without a client secret", undefined],
  ])(
    "passes the client secret to the auto refresh %s",
    async (_label, clientSecret) => {
      const refreshSpy = vi
        .spyOn(main, "refreshToken")
        .mockResolvedValue({ success: true });
      const store = new MemoryStorage();
      setActiveStorage(store);
      const urlParams = await setupCallback(store);
      fetchMock.mockResponseOnce(
        JSON.stringify({
          access_token: "access",
          id_token: "id",
          refresh_token: "refresh",
          expires_in: 3600,
        }),
      );
      const onRefresh = vi.fn();

      await exchangeAuthCode({
        urlParams,
        domain: "https://auth.myapp.com",
        clientId: "test",
        clientSecret,
        redirectURL: "https://myapp.com",
        autoRefresh: true,
        onRefresh,
      });
      vi.advanceTimersByTime(3600 * 1000);

      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(refreshSpy).toHaveBeenCalledWith({
        domain: "https://auth.myapp.com",
        clientId: "test",
        clientSecret,
        onRefresh,
      });
    },
  );
});
