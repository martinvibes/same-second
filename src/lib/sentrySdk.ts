// Only what monitoring uses, named one by one, so the download holds no replay, feedback or tracing extras.
export {
  captureException, dedupeIntegration, globalHandlersIntegration, init, linkedErrorsIntegration, startInactiveSpan,
} from "@sentry/react";
