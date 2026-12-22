export type AppId = "uber" | "bolt" | "booking" | "other";

// dates are YYYY-MM-DD
export type Target =
  | { kind: "ride"; app: AppId; appName: string; pickup: string; dropoff: string; option: string }
  | { kind: "hotel"; app: AppId; appName: string; url: string; hotelName: string;
      checkIn: string; checkOut: string; guests: number; option: string };

export type Field = "app" | "place" | "dates" | "guests" | "option" | "currency";
export type Seen = "seen" | "word" | "mismatch";
export type Taxes = "included" | "excluded" | "not_shown";

export type Entry = {
  playerId: string; nickname: string; device: "phone" | "laptop";
  amountMinor: number; isRange: boolean; currency: string; taxes: Taxes;
  clock: string | null; tzOffsetMin: number; // "HH:MM" as shown; minutes east of UTC
  typed: boolean; labels: string[]; seen: Partial<Record<Field, Seen>>;
  mismatchDetail: Partial<Record<Field, string>>;
};

export type Reason = Field | "basis" | "moment" | "range";
export type Absent = { playerId: string; nickname: string; why: "missing" | "late" | "unreadable" | "unconfirmed" };

export type Verdict = {
  kind: "different" | "same" | "cant_compare" | "not_enough";
  compared: string[]; excluded: { playerId: string; reason: Reason; detail: string }[];
  absent: Absent[]; lowIds: string[]; highIds: string[];
  currency: string | null; gapMinor: number; gapPct: number; // one decimal
  onTheirWord: Field[]; basisUnknown: boolean; clockRange: [string, string] | null;
  publishable: boolean;
};

// What was copied off one screenshot: text exactly as written, or null if it isn't on the screen.
export type RawReading = {
  isPriceScreen: boolean; appName: string | null;
  offers: { option: string | null; priceText: string | null }[];
  hotelName: string | null; checkIn: string | null; checkOut: string | null; guests: string | null;
  from: string | null; to: string | null; taxes: string | null; clock: string | null; labels: string[];
};
