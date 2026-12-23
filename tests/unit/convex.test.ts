import { ConvexReactClient } from "convex/react";
import { afterEach, expect, test, vi } from "vitest";

const load = async (url: string) => {
  vi.resetModules();
  vi.stubEnv("VITE_CONVEX_URL", url);
  return (await import("../../src/lib/convex")).convex;
};
afterEach(() => vi.unstubAllEnvs());

test("one client for the address the build was given", async () => {
  const client = await load("https://example.convex.cloud");
  // By name: resetting the modules gives the class a second identity.
  expect(client?.constructor.name).toBe(ConvexReactClient.name);
  expect(client?.url).toBe("https://example.convex.cloud");
});

test("with no address there's no client, and nothing throws", async () => {
  expect(await load("")).toBeNull();
});
