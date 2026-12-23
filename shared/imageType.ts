// What a file really is, going by its first bytes. An upload's stated type is only what its sender claimed.
const MARKS = [
  ["image/jpeg", [0xff, 0xd8, 0xff], 0],
  ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0],
  ["image/webp", [0x57, 0x45, 0x42, 0x50], 8], // "WEBP", after "RIFF" and the size
] as const;

export const IMAGE_TYPES: readonly string[] = MARKS.map(([type]) => type);

export function imageType(bytes: Uint8Array): string | null {
  const found = MARKS.find(([, mark, from]) => mark.every((byte, i) => bytes[from + i] === byte));
  if (found?.[0] === "image/webp" && String.fromCharCode(...bytes.subarray(0, 4)) !== "RIFF") return null;
  return found?.[0] ?? null;
}
