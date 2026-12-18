import { createHash } from "node:crypto";
import { afterEach, describe, it, expect, vi } from "vitest";
import { IssuerRouteTypes, LoginOptions, PromptTypes, Scopes } from "../types";
import { generateAuthUrl, generatePKCEPair } from "./generateAuthUrl";
import { MemoryStorage, StorageKeys } from "../sessionManager";
import { setActiveStorage } from "./token";

describe("generateAuthUrl", () => {
  it("should generate the correct auth URL with required parameters", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      responseType: "code",
      scope: [Scopes.openid, Scopes.profile],
      loginHint: "user@example.com",
      isCreateOrg: true,
      connectionId: "conn123",
      redirectURL: "https://example.com",
      audience: "audience123",
      state: "state123",
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&login_hint=user%40example.com&is_create_org=true&connection_id=conn123&redirect_uri=https%3A%2F%2Fexample.com&audience=audience123&scope=openid+profile&state=state123&code_challenge_method=S256";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    result.url.searchParams.delete("nonce");
    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");
    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("should generate the register URL when type is 'registration'", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      responseType: "code",
      scope: [Scopes.openid, Scopes.profile],
      state: "state123",
      codeChallenge: "challenge123",
      codeChallengeMethod: "S256",
      redirectURL: "https://example2.com",
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=&scope=openid+profile&state=state123&code_challenge=challenge123&code_challenge_method=S256&prompt=create";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.register,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    result.url.searchParams.delete("nonce");

    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("should include optional parameters if provided", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      responseType: "code",
      scope: [Scopes.openid, Scopes.profile],
      state: "state123",
      codeChallenge: "challenge123",
      codeChallengeMethod: "S256",
      redirectURL: "https://example2.com",
      prompt: PromptTypes.login,
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=&scope=openid+profile&prompt=login&state=state123&code_challenge=challenge123&code_challenge_method=S256";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    result.url.searchParams.delete("nonce");

    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("should handle default responseType if not provided", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
      prompt: PromptTypes.create,
      state: "state123",
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=&scope=openid+profile+offline&prompt=create&state=state123&code_challenge_method=S256";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    result.url.searchParams.delete("nonce");

    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");

    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("should handle default responseType if not provided", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
      prompt: PromptTypes.create,
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=&scope=openid+profile+offline&prompt=create&code_challenge_method=S256";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    const state = result.url.searchParams.get("state");
    expect(state).not.toBeNull();
    expect(state!.length).toBe(32);
    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");
    result.url.searchParams.delete("nonce");
    result.url.searchParams.delete("state");
    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("should update state when active state found", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);

    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      responseType: "code",
      scope: [Scopes.openid, Scopes.profile],
      loginHint: "user@example.com",
      isCreateOrg: true,
      connectionId: "conn123",
      redirectURL: "https://example.com",
      audience: "audience123",
      prompt: PromptTypes.login,
    };

    await generateAuthUrl(domain, IssuerRouteTypes.login, options);

    const state = await store.getSessionItem(StorageKeys.state);
    const nonce = await store.getSessionItem(StorageKeys.nonce);
    const codeVerifier = await store.getSessionItem(StorageKeys.state);

    expect(state).toBeDefined();
    expect(nonce).toBeDefined();
    expect(codeVerifier).toBeDefined();
  });

  it("if state is defined, ensure its stored in correctly", async () => {
    const store = new MemoryStorage();
    setActiveStorage(store);

    const testState = "testState:123";
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      redirectURL: "https://example.com",
      prompt: PromptTypes.login,
      state: testState,
    };

    await generateAuthUrl(domain, IssuerRouteTypes.login, options);

    const state = await store.getSessionItem(StorageKeys.state);

    expect(state).toEqual(testState);
  });

  it("should handle state parameter containing = (URL-encoded so auth URL loads correctly)", async () => {
    const domain = "https://auth.example.com";
    const stateWithEquals = "key=value&other=thing";
    const options: LoginOptions = {
      clientId: "client123",
      scope: [Scopes.openid, Scopes.profile],
      redirectURL: "https://example.com",
      state: stateWithEquals,
    };

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );

    expect(result.state).toBe(stateWithEquals);
    const stateFromUrl = result.url.searchParams.get("state");
    expect(stateFromUrl).toBe(stateWithEquals);
    expect(result.url.toString()).toContain("state=");
    expect(result.url.searchParams.get("state")).toBe(stateWithEquals);
  });

  it("if disableUrlSanitization is set, should leave the redirect the URL alone", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com/",
      prompt: PromptTypes.create,
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com%2F&audience=&scope=openid+profile+offline&prompt=create&code_challenge_method=S256";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
      {
        disableUrlSanitization: true,
      },
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    const state = result.url.searchParams.get("state");
    expect(state).not.toBeNull();
    expect(state!.length).toBe(32);
    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");
    result.url.searchParams.delete("nonce");
    result.url.searchParams.delete("state");
    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("Properties are added when defined", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      clientId: "client123",
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
      prompt: PromptTypes.create,
      properties: {
        utm_campaign: "test",
      },
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=&scope=openid+profile+offline&prompt=create&code_challenge_method=S256&utm_campaign=test";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    const state = result.url.searchParams.get("state");
    expect(state).not.toBeNull();
    expect(state!.length).toBe(32);
    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");
    result.url.searchParams.delete("nonce");
    result.url.searchParams.delete("state");
    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("When non whitelisted properties are added when defined, warn for each one do not add to the url", async () => {
    const consoleWarnSpy = vi.spyOn(console, "warn");

    const domain = "https://auth.example.com";
    const options: LoginOptions<{
      testProperty1: string;
      testProperty2: string;
    }> = {
      clientId: "client123",
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
      prompt: PromptTypes.create,
      properties: {
        utm_campaign: "test",
        testProperty1: "testValue1",
        testProperty2: "testValue2",
      },
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=&scope=openid+profile+offline&prompt=create&code_challenge_method=S256&utm_campaign=test";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    const state = result.url.searchParams.get("state");
    expect(state).not.toBeNull();
    expect(state!.length).toBe(32);
    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");
    result.url.searchParams.delete("nonce");
    result.url.searchParams.delete("state");
    expect(result.url.toString()).toBe(expectedUrl);

    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "Unsupported Property for url generation: ",
      "testProperty1",
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "Unsupported Property for url generation: ",
      "testProperty2",
    );
    expect(consoleWarnSpy).not.toHaveBeenCalledWith(
      "Unsupported Property for url generation: ",
      "utm_campaign",
    );
  });

  it("When non whitelisted properties are added when defined, warn for each one do not add to the url", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions<{
      testProperty1: string;
      testProperty2: string;
    }> = {
      clientId: "client123",
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
      prompt: PromptTypes.create,
      audience: "http://test.test.com https://another.test.com",
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=http%3A%2F%2Ftest.test.com+https%3A%2F%2Fanother.test.com&scope=openid+profile+offline&prompt=create&code_challenge_method=S256";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    const state = result.url.searchParams.get("state");
    expect(state).not.toBeNull();
    expect(state!.length).toBe(32);
    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");
    result.url.searchParams.delete("nonce");
    result.url.searchParams.delete("state");
    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("When non whitelisted properties are added when defined, warn for each one do not add to the url", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions<{
      testProperty1: string;
      testProperty2: string;
    }> = {
      clientId: "client123",
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
      prompt: PromptTypes.create,
      audience: ["http://test.test.com", "https://another.test.com"],
    };
    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=http%3A%2F%2Ftest.test.com+https%3A%2F%2Fanother.test.com&scope=openid+profile+offline&prompt=create&code_challenge_method=S256";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    const state = result.url.searchParams.get("state");
    expect(state).not.toBeNull();
    expect(state!.length).toBe(32);
    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");
    result.url.searchParams.delete("nonce");
    result.url.searchParams.delete("state");
    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("missing clientId", async () => {
    const options: LoginOptions = {
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
    };
    const domain = "https://auth.example.com";
    await expect(() =>
      generateAuthUrl(domain, IssuerRouteTypes.login, options),
    ).rejects.toThrow(`Error generating auth URL: Client ID missing`);
  });

  it("throws on non-Base64 reauthState", async () => {
    const options: LoginOptions = {
      scope: [Scopes.openid],
      redirectURL: "https://example.com",
      reauthState: "!!!", // invalid Base64
    };
    const domain = "https://auth.example.com";

    await expect(
      generateAuthUrl(domain, IssuerRouteTypes.login, options),
    ).rejects.toThrow(/Error handling reauth state:/);
  });

  it("invalid reauthState", async () => {
    const options: LoginOptions = {
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
      reauthState: "e3Rlc3Q6MTIz",
    };
    const domain = "https://auth.example.com";
    await expect(() =>
      generateAuthUrl(domain, IssuerRouteTypes.login, options),
    ).rejects.toThrow(
      /Error handling reauth state: Expected property name or '}' in JSON/,
    );
  });

  it("support reauth state", async () => {
    const domain = "https://auth.example.com";
    const options: LoginOptions = {
      scope: [Scopes.openid, Scopes.profile, Scopes.offline_access],
      redirectURL: "https://example2.com",
      reauthState:
        "eyJjbGllbnRfaWQiOiJjbGllbnRyZWF1dGgiLCJvcmdfY29kZSI6Im9yZ2NvZGVyZWF1dGgifQ==",
    };

    const expectedUrl =
      "https://auth.example.com/oauth2/auth?client_id=clientreauth&response_type=code&redirect_uri=https%3A%2F%2Fexample2.com&audience=&scope=openid+profile+offline&org_code=orgcodereauth&code_challenge_method=S256";

    const result = await generateAuthUrl(
      domain,
      IssuerRouteTypes.login,
      options,
    );
    const nonce = result.url.searchParams.get("nonce");
    expect(nonce).not.toBeNull();
    expect(nonce!.length).toBe(16);
    const state = result.url.searchParams.get("state");
    expect(state).not.toBeNull();
    expect(state!.length).toBe(32);
    const codeChallenge = result.url.searchParams.get("code_challenge");
    expect(codeChallenge!.length).toBeGreaterThanOrEqual(27);
    result.url.searchParams.delete("code_challenge");
    result.url.searchParams.delete("nonce");
    result.url.searchParams.delete("state");
    expect(result.url.toString()).toBe(expectedUrl);
  });

  it("is unchanged when acrValues and maxAge are unset", async () => {
    const result = await generateAuthUrl(
      "https://auth.example.com",
      IssuerRouteTypes.login,
      {
        clientId: "client123",
        responseType: "code",
        scope: [Scopes.openid],
        redirectURL: "https://example.com",
        state: "state123",
        codeChallenge: "challenge123",
        codeChallengeMethod: "S256",
      },
    );
    result.url.searchParams.delete("nonce");

    expect(result.url.toString()).toBe(
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample.com&audience=&scope=openid&state=state123&code_challenge=challenge123&code_challenge_method=S256",
    );
    expect(result.url.searchParams.has("acr_values")).toBe(false);
    expect(result.url.searchParams.has("max_age")).toBe(false);
    expect(result.url.toString()).not.toMatch(/undefined|null|NaN/);
  });

  it("adds acr_values and max_age when they are set", async () => {
    const result = await generateAuthUrl(
      "https://auth.example.com",
      IssuerRouteTypes.login,
      {
        clientId: "client123",
        responseType: "code",
        scope: [Scopes.openid],
        redirectURL: "https://example.com",
        state: "state123",
        codeChallenge: "challenge123",
        codeChallengeMethod: "S256",
        acrValues: "mfa",
        maxAge: 0,
      },
    );
    result.url.searchParams.delete("nonce");

    expect(result.url.searchParams.get("acr_values")).toBe("mfa");
    expect(result.url.searchParams.get("max_age")).toBe("0");
    expect(result.url.toString()).toBe(
      "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample.com&audience=&scope=openid&acr_values=mfa&max_age=0&state=state123&code_challenge=challenge123&code_challenge_method=S256",
    );
  });

  it("space-joins an acrValues list", async () => {
    const result = await generateAuthUrl(
      "https://auth.example.com",
      IssuerRouteTypes.register,
      {
        clientId: "client123",
        responseType: "code",
        scope: [Scopes.openid],
        redirectURL: "https://example.com",
        state: "state123",
        codeChallenge: "challenge123",
        codeChallengeMethod: "S256",
        acrValues: ["mfa", "phr"],
        maxAge: 300,
      },
    );
    result.url.searchParams.delete("nonce");

    expect(result.url.searchParams.get("acr_values")).toBe("mfa phr");
    expect(result.url.searchParams.get("max_age")).toBe("300");
    expect(result.url.searchParams.get("prompt")).toBe("create");
    expect(result.url.toString()).toContain("acr_values=mfa+phr");
  });

  it("omits an empty, null, or NaN maxAge and still builds the URL", async () => {
    for (const maxAge of ["", null, Number.NaN]) {
      const result = await generateAuthUrl(
        "https://auth.example.com",
        IssuerRouteTypes.login,
        {
          clientId: "client123",
          responseType: "code",
          scope: [Scopes.openid],
          redirectURL: "https://example.com",
          state: "state123",
          codeChallenge: "challenge123",
          codeChallengeMethod: "S256",
          maxAge: maxAge as unknown as number,
        },
      );
      result.url.searchParams.delete("nonce");
      expect(result.url.searchParams.has("max_age")).toBe(false);
      expect(result.url.toString()).toBe(
        "https://auth.example.com/oauth2/auth?client_id=client123&response_type=code&redirect_uri=https%3A%2F%2Fexample.com&audience=&scope=openid&state=state123&code_challenge=challenge123&code_challenge_method=S256",
      );
    }
  });

  it("throws for an invalid maxAge before building the URL", async () => {
    await expect(
      generateAuthUrl("https://auth.example.com", IssuerRouteTypes.login, {
        clientId: "client123",
        redirectURL: "https://example.com",
        maxAge: -1,
      }),
    ).rejects.toThrow(/non-negative integer/);
    await expect(
      generateAuthUrl("https://auth.example.com", IssuerRouteTypes.login, {
        clientId: "client123",
        redirectURL: "https://example.com",
        maxAge: 1.5,
      }),
    ).rejects.toThrow(/non-negative integer/);
  });

  it("does not copy an unset max_age through properties or reauth state", async () => {
    const consoleWarnSpy = vi.spyOn(console, "warn");
    const withProperty = await generateAuthUrl(
      "https://auth.example.com",
      IssuerRouteTypes.login,
      {
        clientId: "client123",
        responseType: "code",
        scope: [Scopes.openid],
        redirectURL: "https://example.com",
        state: "state123",
        codeChallenge: "challenge123",
        codeChallengeMethod: "S256",
        properties: {
          max_age: "undefined",
        },
      },
    );
    expect(withProperty.url.searchParams.has("max_age")).toBe(false);
    expect(withProperty.url.toString()).not.toContain("undefined");
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "Unsupported Property for url generation: ",
      "max_age",
    );

    const withReauth = await generateAuthUrl(
      "https://auth.example.com",
      IssuerRouteTypes.login,
      {
        redirectURL: "https://example.com",
        scope: [Scopes.openid],
        state: "state123",
        codeChallenge: "challenge123",
        codeChallengeMethod: "S256",
        reauthState: btoa(
          JSON.stringify({ client_id: "client123", max_age: null }),
        ),
      },
    );
    expect(withReauth.url.searchParams.has("max_age")).toBe(false);
    expect(withReauth.url.searchParams.has("acr_values")).toBe(false);
  });

  describe("with async storage", () => {
    /** A store whose writes land only after a macrotask, like a remote store. */
    class SlowStorage extends MemoryStorage {
      async setSessionItem(
        itemKey: StorageKeys,
        itemValue: unknown,
      ): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 5));
        super.setSessionItem(itemKey, itemValue);
      }
    }

    afterEach(() => {
      setActiveStorage(new MemoryStorage());
    });

    it("persists state, nonce and code verifier before resolving", async () => {
      const store = new SlowStorage();
      setActiveStorage(store);

      const result = await generateAuthUrl(
        "https://auth.example.com",
        IssuerRouteTypes.login,
        { clientId: "client123", redirectURL: "https://example.com" },
      );

      expect(await store.getSessionItem(StorageKeys.state)).toBe(result.state);
      expect(await store.getSessionItem(StorageKeys.nonce)).toBe(result.nonce);
      expect(await store.getSessionItem(StorageKeys.codeVerifier)).toBe(
        result.codeVerifier,
      );
    });

    it("rejects when a storage write fails", async () => {
      const store = new MemoryStorage();
      vi.spyOn(store, "setSessionItem").mockImplementation(
        async (key: StorageKeys) => {
          if (key === StorageKeys.nonce) {
            throw new Error("storage unavailable");
          }
        },
      );
      setActiveStorage(store);

      await expect(
        generateAuthUrl("https://auth.example.com", IssuerRouteTypes.login, {
          clientId: "client123",
          redirectURL: "https://example.com",
        }),
      ).rejects.toThrow("storage unavailable");
    });
  });
});

describe("generatePKCEPair", () => {
  it("should generate a code verifier of length 52", async () => {
    const { codeVerifier } = await generatePKCEPair();
    expect(codeVerifier).toHaveLength(52);
  });

  it("should generate a URL-safe code challenge (no +, /, or trailing =)", async () => {
    const { codeChallenge } = await generatePKCEPair();
    expect(codeChallenge).not.toContain("+");
    expect(codeChallenge).not.toContain("/");
    expect(codeChallenge).not.toMatch(/=$/);
  });

  it("should generate different code verifiers on each call", async () => {
    const pair1 = await generatePKCEPair();
    const pair2 = await generatePKCEPair();
    expect(pair1.codeVerifier).not.toBe(pair2.codeVerifier);
  });

  it("should generate different code challenges on each call", async () => {
    const pair1 = await generatePKCEPair();
    const pair2 = await generatePKCEPair();
    // Code verifiers should be different (random generation)
    expect(pair1.codeVerifier).not.toBe(pair2.codeVerifier);
    // If code verifiers are different, challenges should be different
    // (unless there's a hash collision, which is extremely unlikely)
    expect(pair1.codeChallenge).not.toBe(pair2.codeChallenge);
  });

  it("derives the S256 challenge from the verifier", async () => {
    const { codeVerifier, codeChallenge } = await generatePKCEPair();
    expect(codeChallenge).toBe(
      createHash("sha256").update(codeVerifier).digest("base64url"),
    );
  });

  it("should return both codeVerifier and codeChallenge", async () => {
    const result = await generatePKCEPair();
    expect(result).toHaveProperty("codeVerifier");
    expect(result).toHaveProperty("codeChallenge");
    expect(typeof result.codeVerifier).toBe("string");
    expect(typeof result.codeChallenge).toBe("string");
    expect(result.codeVerifier.length).toBeGreaterThan(0);
    expect(result.codeChallenge.length).toBeGreaterThan(0);
  });

  it("should generate valid base64url characters in code challenge", async () => {
    const { codeChallenge } = await generatePKCEPair();
    // Base64URL characters: A-Z, a-z, 0-9, -, _
    const base64UrlPattern = /^[A-Za-z0-9_-]+$/;
    expect(codeChallenge).toMatch(base64UrlPattern);
  });
});
