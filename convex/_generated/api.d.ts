/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as address from "../address.js";
import type * as again from "../again.js";
import type * as arrival from "../arrival.js";
import type * as buckets from "../buckets.js";
import type * as budget from "../budget.js";
import type * as capture from "../capture.js";
import type * as cleanup from "../cleanup.js";
import type * as consent from "../consent.js";
import type * as crons from "../crons.js";
import type * as demo from "../demo.js";
import type * as demoReading from "../demoReading.js";
import type * as door from "../door.js";
import type * as expiry from "../expiry.js";
import type * as files from "../files.js";
import type * as http from "../http.js";
import type * as lifetimes from "../lifetimes.js";
import type * as limits from "../limits.js";
import type * as picture from "../picture.js";
import type * as players from "../players.js";
import type * as presence from "../presence.js";
import type * as publicTables from "../publicTables.js";
import type * as publish from "../publish.js";
import type * as readPicture from "../readPicture.js";
import type * as reader from "../reader.js";
import type * as readerCheck from "../readerCheck.js";
import type * as reading from "../reading.js";
import type * as recordings from "../recordings.js";
import type * as roomView from "../roomView.js";
import type * as rooms from "../rooms.js";
import type * as roundView from "../roundView.js";
import type * as rounds from "../rounds.js";
import type * as samples from "../samples.js";
import type * as settle from "../settle.js";
import type * as show from "../show.js";
import type * as tickets from "../tickets.js";
import type * as time from "../time.js";
import type * as turn from "../turn.js";
import type * as validators from "../validators.js";
import type * as verdict from "../verdict.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  address: typeof address;
  again: typeof again;
  arrival: typeof arrival;
  buckets: typeof buckets;
  budget: typeof budget;
  capture: typeof capture;
  cleanup: typeof cleanup;
  consent: typeof consent;
  crons: typeof crons;
  demo: typeof demo;
  demoReading: typeof demoReading;
  door: typeof door;
  expiry: typeof expiry;
  files: typeof files;
  http: typeof http;
  lifetimes: typeof lifetimes;
  limits: typeof limits;
  picture: typeof picture;
  players: typeof players;
  presence: typeof presence;
  publicTables: typeof publicTables;
  publish: typeof publish;
  readPicture: typeof readPicture;
  reader: typeof reader;
  readerCheck: typeof readerCheck;
  reading: typeof reading;
  recordings: typeof recordings;
  roomView: typeof roomView;
  rooms: typeof rooms;
  roundView: typeof roundView;
  rounds: typeof rounds;
  samples: typeof samples;
  settle: typeof settle;
  show: typeof show;
  tickets: typeof tickets;
  time: typeof time;
  turn: typeof turn;
  validators: typeof validators;
  verdict: typeof verdict;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  staticHosting: import("@convex-dev/static-hosting/_generated/component.js").ComponentApi<"staticHosting">;
  presence: import("@convex-dev/presence/_generated/component.js").ComponentApi<"presence">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  workpool: import("@convex-dev/workpool/_generated/component.js").ComponentApi<"workpool">;
  demoReaders: import("@convex-dev/workpool/_generated/component.js").ComponentApi<"demoReaders">;
  aggregate: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"aggregate">;
};
