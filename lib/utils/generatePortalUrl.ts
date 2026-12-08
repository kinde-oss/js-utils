import { StorageKeys } from "../sessionManager";
import {
  GeneratePortalUrlParams,
  PortalPage,
  PortalTabs,
  ProfilePage,
} from "../types";
import { sanitizeUrl } from "./sanitizeUrl";
import { getActiveStorage, getClaim } from "./token";

const billingSubNavs = new Set<PortalPage>([
  PortalPage.billing,
  PortalPage.organizationBilling,
]);

const portalTabValues = new Set<string>(Object.values(PortalTabs));

const isPortalTab = (value: unknown): value is PortalTabs =>
  typeof value === "string" && portalTabValues.has(value);

/**
 * Billing tab to send with a portal link.
 *
 * Only the billing pages accept a tab. A tab on any other page, a missing
 * tab, or an unknown value is dropped so the requested sub-nav is still
 * opened. The billing page then opens on payment methods. `invoices` is a
 * known value and is forwarded; until that tab exists, the page also opens
 * on payment methods.
 */
const resolvePortalTab = (
  subNav: PortalPage,
  tab: unknown,
): PortalTabs | undefined => {
  if (!billingSubNavs.has(subNav) || !isPortalTab(tab)) {
    return undefined;
  }
  return tab;
};

/**
 * @deprecated This function is deprecated and will be removed in a future version.
 * Please use `generatePortalUrl` instead.
 */
export const generateProfileUrl = async (params: {
  domain: string;
  returnUrl: string;
  subNav?: ProfilePage;
}): Promise<{
  url: URL;
}> => {
  console.warn(
    "Warning: generateProfileUrl is deprecated. Please use generatePortalUrl instead.",
  );
  return generatePortalUrl({
    domain: params.domain,
    returnUrl: params.returnUrl,
    subNav: params.subNav as unknown as PortalPage,
  });
};

export function isAllowedReturnUrl(
  value: string,
  disallowedProtocols: string[] = [],
): boolean {
  try {
    const u = new URL(value);
    return !disallowedProtocols.includes(u.protocol) && Boolean(u.host);
  } catch {
    return false;
  }
}

/**
 * Generates a URL to the user profile portal
 *
 * @param {Object} options - Configuration options
 * @param {string} options.domain - The domain of the Kinde instance
 * @param {string} options.returnUrl - URL to redirect to after completing the profile flow
 * @param {PortalPage} [options.subNav] - Sub-navigation section to display
 * @param {PortalTabs | null} [options.tab] - Billing tab to open. Sent only
 * for `billing` and `organization_billing`, and only for `invoices`,
 * `payment_methods`, or `billing_information`. Unknown values are ignored.
 * @returns {Promise<{url: URL}>} Object containing the URL to redirect to
 */
export const generatePortalUrl = async ({
  domain,
  returnUrl,
  subNav,
  tab,
}: GeneratePortalUrlParams): Promise<{
  url: URL;
}> => {
  const activeStorage = getActiveStorage();
  if (!activeStorage) {
    throw new Error("generatePortalUrl: Active storage not found");
  }

  const token = (await activeStorage.getSessionItem(
    StorageKeys.accessToken,
  )) as string;
  if (!token) {
    throw new Error("generatePortalUrl: Access Token not found");
  }

  if (!domain || typeof domain !== "string") {
    const issClaim = await getClaim("iss");
    if (!issClaim?.value || typeof issClaim.value !== "string") {
      throw new Error(
        "generatePortalUrl: Unable to determine domain from access token",
      );
    }
    domain = issClaim.value;
  }

  // Validate that returnUrl is an absolute URL using the URL constructor
  if (!isAllowedReturnUrl(returnUrl, ["ftp:", "ws:"])) {
    throw new Error("generatePortalUrl: returnUrl must be an absolute URL");
  }

  const subnav = subNav || PortalPage.profile;
  const params = new URLSearchParams();
  params.set("subnav", subnav);

  const portalTab = resolvePortalTab(subnav, tab);
  if (portalTab) {
    params.set("tab", portalTab);
  }

  params.set("return_url", returnUrl);

  const fetchResponse = await fetch(
    `${sanitizeUrl(domain)}/account_api/v1/portal_link?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  if (!fetchResponse.ok) {
    throw new Error(
      `Failed to fetch profile URL: ${fetchResponse.status} ${fetchResponse.statusText}`,
    );
  }

  const fetchResult = await fetchResponse.json();
  if (!fetchResult.url || typeof fetchResult.url !== "string") {
    throw new Error("Invalid URL received from API");
  }
  try {
    return {
      url: new URL(fetchResult.url),
    };
  } catch (error) {
    console.error(error);
    throw new Error(
      `Invalid URL format received from API: ${fetchResult.url}`,
      { cause: error },
    );
  }
};
