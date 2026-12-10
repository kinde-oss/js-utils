import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const resolutions = vi.hoisted(
  () => new Map<string, { address: string; family: number }[]>(),
);

vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>();
  const lookup = (
    hostname: string,
    options: { all?: boolean },
    callback: (error: Error | null, result: unknown, family?: number) => void,
  ) => {
    const entries = resolutions.get(hostname);
    if (!entries) {
      (actual.lookup as unknown as (...args: unknown[]) => void)(
        hostname,
        options,
        callback,
      );
      return;
    }
    if (options.all) callback(null, entries);
    else callback(null, entries[0].address, entries[0].family);
  };
  return { ...actual, default: { ...actual, lookup }, lookup };
});

import * as core from "./index";
import * as nodeEntry from "./index.node";
import { AgentAuthError } from "./errors";
import { setDefaultTransport } from "./http";

let server: Server;
let port: number;
let connections = 0;

beforeAll(async () => {
  server = createServer((_req, res) => {
    connections += 1;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ client_id: "dcr-1" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  setDefaultTransport(undefined);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const registration = {
  clientName: "a",
  redirectUris: ["https://app.example.com/cb"],
};

describe("the Node entry of the agents module", () => {
  it("exports exactly what the core entry exports", () => {
    expect(Object.keys(nodeEntry).sort()).toEqual(Object.keys(core).sort());
  });

  it("validates resolved addresses without the caller passing a fetch", async () => {
    resolutions.set("rebind.example.com", [
      { address: "127.0.0.1", family: 4 },
    ]);
    const before = connections;
    await expect(
      nodeEntry.registerClient(
        `https://rebind.example.com:${port}/register`,
        registration,
      ),
    ).rejects.toMatchObject({ code: "private_network_blocked" });
    expect(connections).toBe(before);
  });

  it("applies the same validation to discovery", async () => {
    resolutions.set("rebind.example.com", [{ address: "10.0.0.5", family: 4 }]);
    const error = await nodeEntry
      .discoverAgentAuth({
        wwwAuthenticate: "Bearer",
        resourceUrl: "https://rebind.example.com/mcp",
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentAuthError);
    expect(error).toMatchObject({ code: "metadata_unavailable" });
    const causes = (error as AgentAuthError).cause;
    const list = causes instanceof AggregateError ? causes.errors : [causes];
    expect(list.length).toBeGreaterThan(0);
    for (const cause of list) {
      expect(cause).toMatchObject({ code: "private_network_blocked" });
    }
  });

  it("applies the same validation to exchange, refresh and revocation", async () => {
    resolutions.set("rebind.example.com", [
      { address: "169.254.169.254", family: 4 },
    ]);
    const endpoint = "https://rebind.example.com/oauth";
    const resource = "https://api.example.com/mcp";
    await expect(
      nodeEntry.exchangeCode({
        tokenEndpoint: endpoint,
        clientId: "c",
        code: "x",
        codeVerifier: "v",
        redirectUri: "https://app.example.com/cb",
        resource,
      }),
    ).rejects.toMatchObject({ code: "private_network_blocked" });
    await expect(
      nodeEntry.refreshAccessToken({
        tokenEndpoint: endpoint,
        clientId: "c",
        refreshToken: "r",
        resource,
      }),
    ).rejects.toMatchObject({ code: "private_network_blocked" });
    await expect(
      nodeEntry.revokeToken({
        revocationEndpoint: endpoint,
        clientId: "c",
        token: "t",
      }),
    ).rejects.toMatchObject({ code: "private_network_blocked" });
  });

  it("honors allowPrivateNetworks by leaving the address policy to the caller", async () => {
    const result = await nodeEntry.registerClient(
      `http://127.0.0.1:${port}/register`,
      registration,
      { allowPrivateNetworks: true },
    );
    expect(result).toMatchObject({ method: "dcr", clientId: "dcr-1" });
  });

  it("still uses a fetch that the caller passes", async () => {
    const custom = vi.fn(async () =>
      Response.json({ client_id: "custom-1" }, { status: 201 }),
    ) as unknown as typeof fetch;
    const result = await nodeEntry.registerClient(
      "https://auth.example.com/register",
      registration,
      { fetch: custom },
    );
    expect(result).toMatchObject({ clientId: "custom-1" });
    expect(custom).toHaveBeenCalledTimes(1);
  });
});
