// @vitest-environment jsdom
// Nothing private may leave: made-up secrets are thrown at every way into Sentry, and the finished
// envelopes, headers and all, are searched as text.
import * as Sentry from "@sentry/react";
import { renderHook } from "@testing-library/react";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { readingSpan, reportError, startMonitoring, useReadingSpan } from "../../src/lib/sentry";

const SECRETS = [
  "₦8,450", "845000", "Nkechi Testperson", "14 Adeola Made-Up Street", "/r/4821", "room 4821",
  "upload?token=zzUPLOADzz", "a1b2c3d4".repeat(8), "data:image/png;base64,iVBORw0KGgoSECRET",
];
const ALL = SECRETS.join(" | ");
const sent: unknown[] = [];
const transport = () => ({
  send: async (envelope: unknown) => { sent.push(envelope); return {}; },
  flush: async () => true,
});

// Random ids and clock readings could hold "4821" by chance.
const NOISE = /"(event_id|trace_id|span_id|sent_at|timestamp|start_timestamp|public_key|dsn)":("[^"]*"|[\d.]+),?/g;
const asText = () => JSON.stringify(sent, (_, v) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : v))
  .replace(NOISE, "");
const clean = () => { for (const secret of SECRETS) expect(asText()).not.toContain(secret); };
const events = () => (sent as [unknown, [{ type: string }, any][]][]).flatMap(([, items]) =>
  items.map(([header, body]) => ({ ...body, item: header.type })));
const settle = async () => { await Sentry.flush(1_000); await new Promise(done => setTimeout(done, 20)); };

describe("with no address for Sentry", () => {
  test("nothing from it is downloaded or run, and reporting does nothing", async () => {
    const load = vi.fn<() => Promise<never>>();
    await startMonitoring({ load });
    await startMonitoring({ dsn: "", load });
    reportError(new Error("x"));
    readingSpan(Date.now());
    expect(load).not.toHaveBeenCalled();
  });

  test("if it can't be downloaded, nothing breaks", async () => {
    await expect(startMonitoring({ dsn: "https://k@o1.ingest.sentry.io/1", load: () => Promise.reject(new Error("offline")) }))
      .resolves.toBeUndefined();
    expect(() => reportError(new Error("x"))).not.toThrow();
  });
});

describe("what is sent", () => {
  beforeAll(async () => {
    window.history.pushState({}, "", "/r/4821?key=zzUPLOADzz#Nkechi");
    await startMonitoring({ dsn: "https://k@o1.ingest.sentry.io/1", transport });
  });

  test("an error keeps its type, file, line, browser, release and route, and nothing else", async () => {
    const scope = Sentry.getCurrentScope();
    scope.setUser({ username: SECRETS[2], ip_address: "10.1.2.3" });
    scope.setTag("price", ALL);
    scope.setTag(ALL, "x");
    scope.setExtra("props", { ALL });
    scope.setContext("react", { props: ALL });
    scope.setFingerprint([ALL]);
    scope.setTransactionName(ALL);
    scope.addAttachment({ filename: "shot.png", data: ALL });
    Sentry.addBreadcrumb({ category: "console", message: ALL, data: { url: ALL, text: ALL } });
    Sentry.addBreadcrumb({ category: "navigation", data: { from: ALL, to: ALL } });
    console.log(ALL);
    document.body.innerHTML = `<button aria-label="${SECRETS[2]}">${SECRETS[0]}</button>`;
    document.querySelector("button")!.click();

    const error = new TypeError(ALL, { cause: new Error(ALL) });
    error.name = "TypeError";
    error.stack = [`TypeError: ${SECRETS[0]}`,
      `    at Nkechi (${location.origin}/assets/index-AbC12_-9.js:12:34)`,
      `    at up (https://x.convex.cloud/api/storage/upload?token=zzUPLOADzz:1:2)`,
      `    at img (${SECRETS.at(-1)}:1:2)`,
      `    at room (${location.origin}/r/4821:5:6)`].join("\n");
    Object.assign(error, { props: ALL });
    reportError(error);
    await settle();

    clean();
    expect(asText()).not.toContain("10.1.2.3");
    const [event] = events().filter(e => e.item === "event");
    const thrown = event.exception.values.at(-1);
    expect(thrown.type).toBe("TypeError");
    expect(thrown.stacktrace.frames.filter((f: any) => f.filename)).toEqual([
      { filename: "/assets/index-AbC12_-9.js", lineno: 12, colno: 34, in_app: true }]);
    expect(event.tags).toEqual({ route: "/r/:code" });
    expect(event.release).toMatch(/^same-second@/);
    expect(event.contexts.browser.name).toBeTruthy();
    expect(event.breadcrumbs).toBeUndefined();
    expect(event.request).toBeUndefined();
    expect(event.user).toBeUndefined();
  });

  test("which build of our own file broke is kept, so Sentry can show the line, and no other file's", async () => {
    sent.length = 0;
    const at = (file: string) => `Error\n    at x (${file}:1:1)`;
    const ours = `${location.origin}/assets/index-AbC12_-9.js`;
    const badly = `${location.origin}/assets/other-AbC12_-9.js`;
    const elsewhere = `https://x.convex.cloud/${encodeURIComponent(SECRETS[2])}.js`;
    const id = "0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f9";
    vi.stubGlobal("_sentryDebugIds", { [at(ours)]: id, [at(badly)]: ALL, [at(elsewhere)]: id });
    const error = new Error(ALL);
    error.stack = `Error: x\n    at a (${ours}:12:34)\n    at b (${badly}:1:2)\n    at c (${elsewhere}:3:4)`;
    reportError(error);
    await settle();
    vi.unstubAllGlobals();
    clean();
    expect(events()[0].debug_meta).toEqual({
      images: [{ type: "sourcemap", code_file: "/assets/index-AbC12_-9.js", debug_id: id }],
    });
  });

  test("messages, strange names, uncaught errors and rejected promises carry no text either", async () => {
    sent.length = 0;
    Sentry.captureMessage(ALL);
    Sentry.captureException(ALL);
    const odd = new Error(ALL);
    odd.name = SECRETS[2];
    reportError(odd);
    // Sentry listens for events, so real ones are sent. The count below proves each was heard.
    window.dispatchEvent(new ErrorEvent("error", { message: ALL, filename: `${location.origin}/r/4821` }));
    for (const reason of [ALL, { [SECRETS[2]]: ALL }]) {
      window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));
    }
    Sentry.captureEvent({ message: ALL, logentry: { message: "%s", params: [ALL] }, request: { url: ALL },
      modules: { [ALL]: ALL }, server_name: ALL, dist: ALL, logger: ALL,
      exception: { values: [{ type: ALL, value: ALL, module: ALL, mechanism: { type: ALL, data: { ALL } } }] } });
    await settle();
    expect(events()).toHaveLength(7); // one for each of the seven calls above
    for (const event of events()) expect(event.sdk.settings.infer_ip).toBe("never");
    clean();
  });

  test("our own fixed sentences are kept, cut out of whatever surrounds them", async () => {
    sent.length = 0;
    reportError(new Error(`[CONVEX Q(rooms:view)] Uncaught ConvexError: You're not in this room. ${ALL}`));
    await settle();
    clean();
    expect(events()[0].exception.values[0].value).toBe("You're not in this room.");
  });

  test("a reading is timed, and a span can't carry anything out", async () => {
    sent.length = 0;
    readingSpan(Date.now() - 3_000);
    Sentry.startSpan({ name: ALL, op: ALL, attributes: { url: ALL }, forceTransaction: true }, () => {
      Sentry.startSpan({ name: ALL, attributes: { "http.url": ALL } }, span => span.setAttribute(ALL, ALL));
    });
    await settle();
    clean();
    const timed = events().filter(e => e.item === "transaction");
    expect(timed).toHaveLength(1);
    expect(timed[0].transaction).toBe("reading");
    expect(timed[0].timestamp - timed[0].start_timestamp).toBeGreaterThan(2.9);
    expect(timed[0].spans).toEqual([]);
  });

  const read = (attempt: number, more = {}) =>
    ({ attempt, aiDown: false, raw: { isPriceScreen: true, offers: [{}] }, ...more });
  type Seen = Parameters<typeof useReadingSpan>;
  async function timed(...screens: Seen[]) {
    sent.length = 0;
    const [first, ...rest] = screens;
    const hook = renderHook((seen: Seen) => useReadingSpan(...seen), { initialProps: first });
    for (const seen of rest) hook.rerender(seen);
    await settle();
    hook.unmount();
    return events().map(e => e.transaction);
  }

  test("a screenshot is timed from sending until its reading is filled in", async () => {
    expect(await timed([false, "capture", null], [true, "capture", null], [true, "reading", read(1)],
      [false, "reading", read(1)], [false, "check", read(1)])).toEqual(["reading"]);
    // Sent again from the check screen, and taken.
    expect(await timed([false, "check", read(1)], [true, "check", read(1)], [true, "reading", read(2)],
      [false, "check", read(2)])).toEqual(["reading"]);
  });

  test("a refused resend from the check screen isn't a reading", async () => {
    expect(await timed([false, "check", read(1)], [true, "check", read(1)], [false, "check", read(1)])).toEqual([]);
  });

  test("a failed reading isn't timed", async () => {
    for (const failed of [{ aiDown: true, raw: null }, { raw: { isPriceScreen: false, offers: [] } }]) {
      expect(await timed([true, "capture", null], [false, "check", read(1, failed)])).toEqual([]);
    }
    expect(await timed([true, "capture", null], [false, "capture", read(1)])).toEqual([]);
  });

  test("a reading whose start this tab didn't see isn't timed", async () => {
    expect(await timed([false, "reading", read(1)], [false, "check", read(1)])).toEqual([]);
  });

  test("replay, feedback and fetch or click watching aren't switched on", () => {
    const names = Object.keys((Sentry.getClient() as any)._integrations);
    expect(names.sort()).toEqual(["Dedupe", "GlobalHandlers", "LinkedErrors"]);
  });
});
