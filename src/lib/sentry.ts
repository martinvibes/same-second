// Error monitoring. Without VITE_SENTRY_DSN none of Sentry is downloaded. With it, an event is rebuilt
// from the little we allow (error type, our own sentences, file and line, browser, release, route),
// so whatever Sentry gathers by itself is left behind. Nothing here may break a round.
import type { BrowserOptions, ErrorEvent, Event } from "@sentry/react";
import { useEffect, useRef } from "react";

const load = async () => {
  const sdk = await import("./sentrySdk");
  const { init, captureException, startInactiveSpan } = sdk;
  return {
    init, captureException, startInactiveSpan,
    integrations: () =>
      [sdk.globalHandlersIntegration(), sdk.linkedErrorsIntegration(), sdk.dedupeIntegration()],
  };
};

type Sdk = Awaited<ReturnType<typeof load>>;
let loading: Promise<Sdk | null> | null = null;

// Sentences written in this repo. Only the sentence itself is sent, never what surrounds it.
const OURS = [
  "Badly formed tab id", "Too many heartbeats", "Badly formed player key", "You're not in this room.",
  "No such attempt", "That isn't your entry.", "Impossible time zone", "That person isn't in this room.",
];
const TYPES = new Set([
  "Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError", "EvalError", "AggregateError",
  "AbortError", "ChunkLoadError", "ConvexError", "DataCloneError", "EncodingError", "InvalidStateError",
  "NetworkError", "NotAllowedError", "NotFoundError", "NotSupportedError", "QuotaExceededError", "SecurityError",
]);
const PAGES = ["/", "/new", "/proof", "/solo", "/rounds", "/privacy"];

export const routeOf = (path: string) =>
  /^\/r\/[^/]+$/.test(path) ? "/r/:code" : PAGES.includes(path) ? path : "other";

function browser() {
  for (const [name, pattern] of [["Edge", /Edg\w*\/(\d+)/], ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["Chrome", /(?:Chrome|CriOS)\/(\d+)/], ["Safari", /Version\/(\d+).*Safari/]] as const) {
    const version = navigator.userAgent.match(pattern)?.[1];
    if (version) return { name, version };
  }
  return { name: "other" };
}

// Only our own built files, or the source files in development.
function file(name: string | undefined) {
  try {
    const { origin, pathname } = new URL(name!, location.origin);
    const ours = /^\/(assets\/[\w-]+-[\w-]{8}\.js|src\/[A-Za-z/]+\.tsx?)$/.test(pathname);
    return origin === location.origin && ours ? pathname : null;
  } catch {
    return null;
  }
}

const number = (n: unknown) => (typeof n === "number" ? n : undefined);
const hex = (id: unknown) => (typeof id === "string" && /^[0-9a-f]{16,32}$/.test(id) ? id : undefined);

// Which build of our file broke, so Sentry can find its source map and show the line.
function builds(event: Event) {
  const images = event.debug_meta?.images?.flatMap((image) => {
    const code_file = image.type === "sourcemap" ? file(image.code_file) : null;
    if (image.type !== "sourcemap" || !code_file || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(image.debug_id)) return [];
    return [{ type: "sourcemap" as const, code_file, debug_id: image.debug_id }];
  });
  return images?.length ? { debug_meta: { images } } : {};
}

function common(event: Event) {
  const release = import.meta.env.VITE_SENTRY_RELEASE;
  return {
    event_id: hex(event.event_id),
    timestamp: number(event.timestamp),
    platform: "javascript",
    environment: import.meta.env.MODE,
    release: /^[0-9a-f]{7,40}$/.test(release ?? "") ? release : "same-second@0.1.0",
    tags: { route: routeOf(location.pathname) },
    // Sentry would otherwise take the address the request came from.
    sdk: { name: "sentry.javascript.react", version: event.sdk?.version, settings: { infer_ip: "never" as const } },
  };
}

function cleanError(event: ErrorEvent): ErrorEvent {
  const values = event.exception?.values?.map(({ type, value, mechanism, stacktrace }) => ({
    type: TYPES.has(type ?? "") ? type : "Error",
    value: OURS.find((sentence) => value?.includes(sentence)),
    mechanism: mechanism && { type: "generic", handled: mechanism.handled === true },
    stacktrace: stacktrace && {
      frames: stacktrace.frames?.flatMap((frame) => {
        const filename = file(frame.filename);
        const { lineno, colno } = frame;
        return filename ? [{ filename, lineno: number(lineno), colno: number(colno), in_app: true }] : [];
      }),
    },
  }));
  return {
    ...common(event), ...builds(event), type: undefined, level: "error",
    contexts: { browser: browser() },
    exception: { values: values ?? [{ type: "Error" }] },
  };
}

// The one thing timed is a reading. Any other transaction is dropped, and so are all child spans.
function cleanTiming<T extends Event>(event: T) {
  const trace = event.contexts?.trace;
  if (event.transaction !== "reading") return null;
  return {
    ...common(event), type: "transaction" as const, transaction: "reading",
    transaction_info: { source: "custom" as const },
    start_timestamp: number(event.start_timestamp),
    contexts: {
      browser: browser(),
      trace: { trace_id: hex(trace?.trace_id)!, span_id: hex(trace?.span_id)!, op: "reading" },
    },
    spans: [],
  };
}

const OPTIONS: BrowserOptions = {
  defaultIntegrations: false,
  // Version 11 has no sendDefaultPii: each kind of data is refused by name.
  dataCollection: {
    userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
    stackFrameVariables: false, frameContextLines: 0, genAI: { inputs: false, outputs: false },
  },
  // Whole transactions, so that one hook sees everything about a timing.
  traceLifecycle: "static",
  tracesSampleRate: 1,
  sendClientReports: false,
  tracePropagationTargets: [],
  beforeSend: (event, hint) => {
    try {
      hint.attachments = [];
      return cleanError(event);
    } catch {
      return null;
    }
  },
  beforeSendTransaction: (event, hint) => {
    try {
      hint.attachments = [];
      return cleanTiming(event);
    } catch {
      return null;
    }
  },
  beforeBreadcrumb: () => null,
  beforeSendLog: () => null,
  beforeSendMetric: () => null,
};

type Start = { dsn?: string; load?: () => Promise<Sdk>; transport?: BrowserOptions["transport"] };

export async function startMonitoring({
  dsn = import.meta.env.VITE_SENTRY_DSN, load: fetchSdk = load, transport,
}: Start = {}): Promise<void> {
  if (!dsn) return;
  loading = fetchSdk().then((sdk) => {
    sdk.init({ ...OPTIONS, dsn, integrations: sdk.integrations(), ...(transport && { transport }) });
    return sdk;
  }).catch(() => null);
  await loading;
}

// Waits for the download, so a crash in the first moments is still reported.
function use(what: (sdk: Sdk) => void) {
  void loading?.then((sdk) => sdk && what(sdk)).catch(() => {});
}

export function reportError(error: unknown) {
  use((sdk) => sdk.captureException(error));
}

export function readingSpan(startedAt: number) {
  const endedAt = Date.now();
  use((sdk) => sdk.startInactiveSpan(
    { name: "reading", op: "reading", startTime: new Date(startedAt), forceTransaction: true },
  ).end(new Date(endedAt)));
}

type Mine = {
  attempt: number; aiDown: boolean; raw: { isPriceScreen: boolean; offers: unknown[] } | null;
} | null | undefined;

/**
 * Times a screenshot sent from this tab until its reading is on screen, filled in. Not timed: a send
 * that was refused (no newer attempt), a reading that failed, and one whose start this tab didn't see.
 */
export function useReadingSpan(sending: boolean, step: string, mine: Mine) {
  const since = useRef<{ at: number; attempt: number } | null>(null);
  const attempt = mine?.attempt ?? 0;
  const filled = !mine?.aiDown && !!mine?.raw?.isPriceScreen && mine.raw.offers.length > 0;
  useEffect(() => {
    if (sending) since.current ??= { at: Date.now(), attempt };
    else if (step !== "reading") {
      const sent = since.current;
      if (sent && step === "check" && filled && attempt > sent.attempt) readingSpan(sent.at);
      since.current = null;
    }
  }, [sending, step, attempt, filled]);
}
