import { expect, test, type Page } from "@playwright/test";

const LIMIT = 2_000_000;
const NOT_A_PICTURE = "That isn’t a picture. Send a screenshot.";
const CANT_OPEN = "Your browser can’t open this photo. Take a screenshot instead.";
const UNREADABLE = "We couldn’t open that file. Save the screenshot to this device and try again.";
const TOO_BIG = "That picture is too big.";

type Source =
  | { draw: "screen" | "noise" | "halves" | "clear"; width: number; height: number; type: "image/png" | "image/jpeg"; exif?: number[] }
  | { bytes: number[]; size?: number; type: string };

// Makes the file in the page, shrinks it there, and reports what came out.
function shrink(page: Page, source: Source) {
  return page.evaluate(async source => {
    const path = "/src/lib/image.ts";
    const { shrinkImage, ImageProblem } = await import(path) as typeof import("../../src/lib/image");

    let file: File;
    if ("bytes" in source) {
      const bytes = new Uint8Array(source.size ?? source.bytes.length);
      bytes.set(source.bytes);
      file = new File([bytes], "shot.png", { type: source.type });
    } else {
      const { draw, width, height, type, exif } = source;
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const pen = canvas.getContext("2d")!;
      if (draw === "screen") { // a scrolling list of prices
        pen.fillStyle = "white";
        pen.fillRect(0, 0, width, height);
        pen.fillStyle = "black";
        for (let y = 60, i = 1; y < height; y += 90, i++) {
          pen.font = "48px sans-serif";
          pen.fillText(`Room ${i}: Double, sea view`, 40, y);
          pen.font = "33px sans-serif"; // 11pt on a 3x screen
          pen.fillText(`US$${100 + i} includes taxes and fees`, 40, y + 40);
        }
      } else if (draw === "noise") { // nothing compresses worse
        const data = pen.createImageData(width, height);
        for (let i = 0; i < data.data.length; i++) data.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
        pen.putImageData(data, 0, 0);
      } else if (draw === "halves") { // red left, blue right
        pen.fillStyle = "red";
        pen.fillRect(0, 0, width / 2, height);
        pen.fillStyle = "blue";
        pen.fillRect(width / 2, 0, width / 2, height);
      } // "clear" leaves every pixel transparent
      const blob = await new Promise<Blob>(done => canvas.toBlob(b => done(b!), type, 0.92));
      let bytes = new Uint8Array(await blob.arrayBuffer());
      if (exif) bytes = new Uint8Array([...bytes.slice(0, 2), ...exif, ...bytes.slice(2)]); // after the start marker
      file = new File([bytes], "shot", { type });
    }

    let opened = 0, closed = 0;
    const decode = window.createImageBitmap;
    window.createImageBitmap = (async (...args: Parameters<typeof decode>) => {
      const bitmap = await decode(...args);
      opened++;
      const close = bitmap.close.bind(bitmap);
      bitmap.close = () => { closed++; close(); };
      return bitmap;
    }) as typeof decode;

    try {
      const out = await shrinkImage(file);
      const picture = await decode(out);
      const canvas = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height });
      const pen = canvas.getContext("2d")!;
      pen.drawImage(picture, 0, 0);
      const at = (x: number, y: number) => [...pen.getImageData(Math.floor(x * (picture.width - 1)), Math.floor(y * (picture.height - 1)), 1, 1).data];
      return {
        width: picture.width, height: picture.height, size: out.size, type: out.type,
        opened, closed,
        bytes: Array.from(new Uint8Array(await out.arrayBuffer())),
        topLeft: at(0, 0), middle: at(0.5, 0.5), top: at(0.5, 0.2), bottom: at(0.5, 0.8),
      };
    } catch (error) {
      return { problem: error instanceof ImageProblem ? error.message : `unexpected: ${error}` };
    } finally {
      window.createImageBitmap = decode;
    }
  }, source);
}

async function picture(page: Page, source: Source) {
  const result = await shrink(page, source);
  if ("problem" in result) throw new Error(result.problem);
  return result;
}

// The labels of the JPEG's header blocks, up to where the pixels start.
function blocks(bytes: number[]) {
  const found: number[] = [];
  for (let i = 2; bytes[i] === 0xff && bytes[i + 1] !== 0xda; i += 2 + bytes[i + 2]! * 256 + bytes[i + 3]!) found.push(bytes[i + 1]!);
  return found;
}

// An EXIF block by hand, big-endian: camera make, orientation, time taken and a GPS position.
function exif(orientation: number) {
  const u16 = (n: number) => [n >> 8 & 255, n & 255];
  const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 65535)];
  const text = (s: string) => [...s].map(c => c.charCodeAt(0)).concat(0);
  type Entry = [tag: number, type: number, count: number, data: number[]];
  // A directory at `at`: entries, then whatever doesn't fit in an entry's four bytes.
  const directory = (at: number, entries: Entry[]) => {
    let spill = at + 2 + entries.length * 12 + 4;
    const extra: number[] = [];
    const table = entries.flatMap(([tag, type, count, data]) => {
      let value = [...data, 0, 0, 0].slice(0, 4);
      if (data.length > 4) {
        value = u32(spill);
        extra.push(...data);
        spill += data.length;
      }
      return [...u16(tag), ...u16(type), ...u32(count), ...value];
    });
    return [...u16(entries.length), ...table, ...u32(0), ...extra];
  };
  const main = (gpsAt: number): Entry[] => [
    [0x010f, 2, 12, text("SecretPhone")],
    [0x0112, 3, 1, u16(orientation)],
    [0x0132, 2, 20, text("2026:12:23 10:00:00")],
    [0x8825, 4, 1, u32(gpsAt)],
  ];
  const gpsAt = 8 + directory(8, main(0)).length;
  const degrees = [6, 27, 11].flatMap(n => [...u32(n), ...u32(1)]);
  const tiff = [
    ...text("MM").slice(0, 2), ...u16(42), ...u32(8),
    ...directory(8, main(gpsAt)),
    ...directory(gpsAt, [[1, 2, 2, text("N")], [2, 5, 3, degrees]]),
  ];
  const body = [...text("Exif"), 0, ...tiff];
  return [0xff, 0xe1, ...u16(body.length + 2), ...body];
}

const holds = (bytes: number[], words: string) => Buffer.from(bytes).includes(words);

test.beforeEach(async ({ page }) => {
  await page.goto("/tests/e2e/blank.html");
});

test("place, device and time go in, none come out", async ({ page }) => {
  // The same block turns the picture in the next test, so the browser does read it.
  const out = await picture(page, { draw: "halves", width: 400, height: 200, type: "image/jpeg", exif: exif(1) });
  expect(out.type).toBe("image/jpeg");
  // Only the JFIF header and, at most, a colour profile. No EXIF, XMP, IPTC or comment.
  expect(blocks(out.bytes).filter(b => b >= 0xe0 && b !== 0xe0 && b !== 0xe2)).toEqual([]);
  for (const words of ["Exif", "SecretPhone", "2026:12:23", "http://ns.adobe.com"]) expect(holds(out.bytes, words)).toBe(false);
});

test("orientation 6 comes out upright", async ({ page }) => {
  const out = await picture(page, { draw: "halves", width: 400, height: 200, type: "image/jpeg", exif: exif(6) });
  expect([out.width, out.height]).toEqual([200, 400]);
  // Turned a quarter clockwise: the stored left (red) is now the top.
  expect(out.top[0]).toBeGreaterThan(200);
  expect(out.top[2]).toBeLessThan(60);
  expect(out.bottom[2]).toBeGreaterThan(200);
  expect(out.bottom[0]).toBeLessThan(60);
});

test("a 1170 x 9000 scrolling screenshot keeps 900 across", async ({ page }) => {
  const out = await picture(page, { draw: "screen", width: 1170, height: 9000, type: "image/png" });
  expect([out.width, out.height]).toEqual([900, 6923]);
  expect(out.size).toBeLessThan(LIMIT);
  expect([out.opened, out.closed]).toEqual([1, 1]);
  await test.info().attach("tall.jpg", { body: Buffer.from(out.bytes), contentType: "image/jpeg" });
});

for (const [name, width, height, expected] of [
  ["a phone screenshot comes to 2000 on its long side", 1170, 2532, [924, 2000]],
  ["a laptop screenshot comes to 2000 on its long side", 2880, 1800, [2000, 1250]],
  ["a very wide picture keeps 900 down", 9000, 1170, [6923, 900]],
  ["a very tall picture stops at 8 million pixels", 1170, 15000, [789, 10127]],
  ["an extreme shape stops at 16,000 on a side", 1170, 60000, [312, 16000]],
  ["a hairline keeps at least one pixel across", 2, 60000, [1, 16000]],
] as const) {
  test(name, async ({ page }) => {
    const out = await picture(page, { draw: "halves", width, height, type: "image/png" });
    expect([out.width, out.height]).toEqual(expected);
    expect(out.width * out.height).toBeLessThanOrEqual(8_000_000);
  });
}

test("noise that's too heavy at 0.85 loses quality until it fits", async ({ page }) => {
  const out = await picture(page, { draw: "noise", width: 2000, height: 2000, type: "image/png" });
  expect(out.size).toBeLessThan(LIMIT);
  expect(out.size).toBeGreaterThan(1_500_000); // no more quality lost than it had to
  expect([out.width, out.height]).toEqual([2000, 2000]);
});

// The encoder is made to come out heavy, so that every step is seen.
test("quality goes down first, then size", async ({ page }) => {
  const tries = await page.evaluate(async () => {
    const path = "/src/lib/image.ts";
    const { shrinkImage } = await import(path) as typeof import("../../src/lib/image");
    const source = Object.assign(document.createElement("canvas"), { width: 2000, height: 1000 });
    source.getContext("2d")!.fillRect(0, 0, 10, 10);
    const png = await new Promise<Blob>(done => source.toBlob(b => done(b!)));

    const tries: [width: number, height: number, quality: number][] = [];
    const real = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, type, quality) {
      tries.push([this.width, this.height, quality as number]);
      if (this.width > 1500) done(new Blob([new Uint8Array(2_000_000)])); // exactly the limit is still too much
      else real.call(this, done, type, quality);
    };
    try {
      await shrinkImage(new File([png], "shot.png"));
    } finally {
      HTMLCanvasElement.prototype.toBlob = real;
    }
    return tries;
  });
  expect(tries).toEqual([
    [2000, 1000, 0.85], [2000, 1000, 0.75], [2000, 1000, 0.65], [2000, 1000, 0.55],
    [1700, 850, 0.55], [1445, 722, 0.55],
  ]);
});

test("a small picture stays its size", async ({ page }) => {
  const out = await picture(page, { draw: "halves", width: 300, height: 500, type: "image/png" });
  expect([out.width, out.height, out.type]).toEqual([300, 500, "image/jpeg"]);
});

test("a transparent PNG gets a white background", async ({ page }) => {
  const out = await picture(page, { draw: "clear", width: 50, height: 50, type: "image/png" });
  expect(out.topLeft).toEqual([255, 255, 255, 255]);
  expect(out.middle).toEqual([255, 255, 255, 255]);
});

const ascii = (s: string) => [...s].map(c => c.charCodeAt(0));
const PNG = [0x89, ...ascii("PNG"), 13, 10, 26, 10];

for (const [name, source, problem] of [
  ["a HEIC photo this browser can't read", { bytes: [0, 0, 0, 24, ...ascii("ftypheic"), ...Array(12).fill(0)], type: "image/heic" }, CANT_OPEN],
  ["a broken PNG", { bytes: [...PNG, 1, 2, 3], type: "image/png" }, CANT_OPEN],
  ["a web page named .png", { bytes: ascii("<!doctype html><title>no</title>"), type: "image/png" }, NOT_A_PICTURE],
  ["a film", { bytes: [0, 0, 0, 24, ...ascii("ftypmp42"), ...Array(12).fill(0)], type: "video/mp4" }, NOT_A_PICTURE],
  ["an empty file", { bytes: [], type: "image/png" }, NOT_A_PICTURE],
  ["a file over 40 MB", { bytes: PNG, size: 40_000_001, type: "image/png" }, TOO_BIG],
] as const) {
  test(`refuses ${name}`, async ({ page }) => {
    expect(await shrink(page, { ...source, bytes: [...source.bytes] })).toEqual({ problem });
  });
}

test("a file that can't be read at all gets a sentence, not a browser error", async ({ page }) => {
  const problem = await page.evaluate(async () => {
    const path = "/src/lib/image.ts";
    const { shrinkImage, ImageProblem } = await import(path) as typeof import("../../src/lib/image");
    // What a moved file, or a cloud photo that isn't on the phone, does.
    Blob.prototype.arrayBuffer = () => Promise.reject(new DOMException("gone", "NotReadableError"));
    try {
      await shrinkImage(new File(["x"], "shot.png"));
    } catch (error) {
      return error instanceof ImageProblem ? error.message : `unexpected: ${error}`;
    }
  });
  expect(problem).toBe(UNREADABLE);
});

test("a browser that doesn't know the orientation option still gets the picture", async ({ page }) => {
  const size = await page.evaluate(async () => {
    const path = "/src/lib/image.ts";
    const { shrinkImage } = await import(path) as typeof import("../../src/lib/image");
    const source = Object.assign(document.createElement("canvas"), { width: 30, height: 40 });
    source.getContext("2d")!.fillRect(0, 0, 10, 10);
    const png = await new Promise<Blob>(done => source.toBlob(b => done(b!)));
    const decode = window.createImageBitmap;
    window.createImageBitmap = ((file: Blob, options?: ImageBitmapOptions) =>
      options ? Promise.reject(new TypeError("unknown enum value")) : decode(file)) as typeof decode;
    const out = await shrinkImage(new File([png], "shot.png"));
    const picture = await decode(out);
    return [picture.width, picture.height];
  });
  expect(size).toEqual([30, 40]);
});
