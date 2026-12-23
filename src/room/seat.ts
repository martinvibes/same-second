// Which room, and who is asking. Sent with every call, never shown: the key is the person's secret.
export type Seat = { code: string; playerKey: string };
