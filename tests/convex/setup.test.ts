import { expect, test } from "vitest";
import { components } from "../../convex/_generated/api";
import { initTest } from "./setup";

test("initTest() answers calls to every component", async () => {
  const t = initTest();

  await t.run(async (ctx) => {
    expect(
      await ctx.runQuery(components.staticHosting.lib.getCurrentDeployment, {}),
    ).toBeNull();
    expect(
      await ctx.runQuery(components.presence.public.listRoom, {
        roomId: "test-room",
      }),
    ).toEqual([]);
    expect(
      await ctx.runMutation(components.rateLimiter.lib.rateLimit, {
        name: "test",
        config: { kind: "fixed window", rate: 1, period: 1000 },
      }),
    ).toMatchObject({ ok: true });
    expect(
      await ctx.runQuery(components.aggregate.btree.aggregateBetween, {}),
    ).toEqual({ count: 0, sum: 0 });
    expect(
      await ctx.runQuery(components.workpool.lib.statusBatch, { ids: [] }),
    ).toEqual([]);
  });
});
