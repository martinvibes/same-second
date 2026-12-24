// Timings that the server and the screens both need.
export const GO_DELAY_MS = 5_000; // from the host's start to GO
export const HEARTBEAT_MS = 10_000;
export const HOST_AWAY_MS = 30_000; // then someone else may take over
export const UPLOAD_GRACE_MS = 20_000; // after capture closes, for a picture still on its way
export const HARD_STOP_MS = 80_000; // after capture closes, everything still open is put out
