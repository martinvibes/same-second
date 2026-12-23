// Makes any screenshot small enough to send, with nothing in it but what's on the screen.

const MAX_FILE = 40_000_000;
const UNDER = 2_000_000;
const LONG_SIDE = 2000;
const QUALITIES = [0.85, 0.75, 0.65, 0.55];
const SHRINK = 0.85; // of each side, once quality can't go lower

const NOT_A_PICTURE = "That isn't a picture. Send a screenshot.";
const CANT_OPEN = "Your browser can't open this photo. Take a screenshot instead.";

export class ImageProblem extends Error {}

export async function shrinkImage(file: File): Promise<Blob> {
  if (file.size > MAX_FILE) throw new ImageProblem("That picture is too big.");
  if (!file.size) throw new ImageProblem(NOT_A_PICTURE);
  let bitmap: ImageBitmap;
  try {
    // "from-image" turns it the way the camera said to.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageProblem(await looksLikePicture(file) ? CANT_OPEN : NOT_A_PICTURE);
  }
  // A canvas holds pixels only, so what it exports carries no place, device or time.
  const canvas = document.createElement("canvas");
  try {
    let scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    for (let step = 0; ; step++) {
      const blob = await draw(canvas, bitmap, scale, QUALITIES[Math.min(step, QUALITIES.length - 1)]!);
      if (blob.size < UNDER) return blob;
      if (step >= QUALITIES.length - 1) scale *= SHRINK;
    }
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0; // Safari keeps a canvas's memory until it's emptied
  }
}

function draw(canvas: HTMLCanvasElement, bitmap: ImageBitmap, scale: number, quality: number): Promise<Blob> {
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const pen = canvas.getContext("2d");
  if (!pen) throw new ImageProblem(CANT_OPEN);
  pen.fillStyle = "white"; // JPEG has no transparency, and would show it black
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((done, fail) =>
    canvas.toBlob(blob => blob ? done(blob) : fail(new ImageProblem(CANT_OPEN)), "image/jpeg", quality));
}

// By its first bytes, not its name: JPEG, PNG, GIF, WebP, BMP, TIFF, HEIC or AVIF.
async function looksLikePicture(file: File): Promise<boolean> {
  const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  return /^(\xff\xd8\xff|\x89PNG|GIF8|RIFF....WEBP|BM|II\*\0|MM\0\*|....ftyp(hei[cxms]|hev[cx]|mif1|msf1|avi[fs]))/s.test(start);
}
