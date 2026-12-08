import { describe, it, expect } from "vitest";
import * as index from "./main";
import * as types from "./types";
import * as utils from "./utils";
import * as sessionManager from "./sessionManager";
import { withTokenSessionLock } from "./utils/tokenGeneration";

describe("index exports", () => {
  it("should export everything from types", () => {
    Object.keys(types).forEach((key) => {
      expect(index).toHaveProperty(key);
    });
  });

  it("should export everything from utils", () => {
    Object.keys(utils).forEach((key) => {
      expect(index).toHaveProperty(key);
    });
  });

  it("should export everything from sessionManager", () => {
    Object.keys(sessionManager).forEach((key) => {
      expect(index).toHaveProperty(key);
    });
  });

  it("should expose the existing token-session lock through the public entry point", () => {
    expect(index.withTokenSessionLock).toBe(withTokenSessionLock);
  });

  it("should not export anything extra", () => {
    const actualExports = Object.keys(index);

    const expectedExports = [
      // types
      "IssuerRouteTypes",
      "PromptTypes",
      "Scopes",
      "StorageKeys",
      "RefreshType",
      "PortalPage",
      "PortalTabs",
      "SessionBase",
      "ProfilePage",
      "TimeoutActivityType",

      // utils
      "base64UrlEncode",
      "base64UrlDecode",
      "extractAuthResults",
      "generateAuthUrl",
      "generatePortalUrl",
      "generateProfileUrl",
      "generateRandomString",
      "mapLoginMethodParamsForUrl",
      "sanitizeUrl",
      "exchangeAuthCode",
      "withTokenSessionLock",
      "isAuthenticated",
      "isTokenExpired",
      "refreshToken",
      "checkAuth",
      "isCustomDomain",
      "setRefreshTimer",
      "clearRefreshTimer",
      "splitString",
      "generateKindeSDKHeader",
      "navigateToKinde",
      "updateActivityTimestamp",
      "sessionManagerActivityProxy",
      "isClient",
      "isServer",
      "switchOrg",
      "UnmetAuthenticationRequirementsError",
      "LoginRequiredError",
      "StepUpRequiredError",
      "isStepUpSupported",
      "readAuthenticationContext",
      "getAuthenticationContext",
      "getAuthenticationContextSync",
      "hasAuthenticationContext",
      "readCallbackAuthenticationError",
      "stepUp",
      "readStepUpState",
      "buildStepUpChallenge",
      "parseStepUpChallenge",
      "stepUpRequiredFromResponse",

      // session manager
      "MemoryStorage",
      "ChromeStore",
      "LocalStorage",
      "storageSettings",

      // token utils
      "getActiveStorage",
      "has",
      "hasPermissions",
      "hasRoles",
      "hasFeatureFlags",
      "hasBillingEntitlements",
      "hasActiveStorage",
      "clearActiveStorage",
      "clearInsecureStorage",
      "getInsecureStorage",
      "hasInsecureStorage",
      "setInsecureStorage",
      "getClaim",
      "getClaimSync",
      "getClaims",
      "getClaimsSync",
      "getCurrentOrganization",
      "getCurrentOrganizationSync",
      "getDecodedToken",
      "getDecodedTokenSync",
      "getEntitlements",
      "getEntitlement",
      "getRawToken",
      "getRawTokenSync",
      "getFlag",
      "getFlagSync",
      "getPermission",
      "getPermissionSync",
      "getPermissions",
      "getPermissionsSync",
      "getRoles",
      "getRolesSync",
      "getUserOrganizations",
      "getUserOrganizationsSync",
      "getUserProfile",
      "getUserProfileSync",
      "setActiveStorage",

      // config
      "frameworkSettings",
    ];

    expect(actualExports.sort()).toEqual(expectedExports.sort());
  });
});
