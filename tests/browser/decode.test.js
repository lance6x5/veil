/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Cleaned files must still decode to exactly the same pixels.
import { assert, bytesOf, run, test } from "./harness.js";
import { processFile } from "../../src/core/scrub.js";
import {
  app1Exif, app1Xmp, app2Icc, com, extendWebp, iccProfile, injectJpeg, injectPng, itxtData, pngChunk, sampleExif, SAMPLE_XMP, textData,
} from "../fixtures/build.js";

const W = 64;
const H = 48;

/** A small picture with a gradient and a corner mark, so rotation is visible. */
function picture() {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#00739F");
  g.addColorStop(1, "#F4F5F2");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#B3261E";
  ctx.fillRect(0, 0, 16, 12);
  return c;
}

/** @param {string} type @param {number} [q] */
async function encode(type, q) {
  const blob = await new Promise((resolve) => picture().toBlob(resolve, type, q));
  assert(blob && /** @type {Blob} */ (blob).type === type, `the browser can't encode ${type}`);
  return bytesOf(/** @type {Blob} */ (blob));
}

/**
 * Decode to RGBA, ignoring or honoring the rotation flag.
 * @param {Uint8Array} bytes @param {string} type @param {"none" | "from-image"} [orient]
 */
async function decode(bytes, type, orient = "none") {
  const bmp = await createImageBitmap(new Blob([/** @type {BlobPart} */ (bytes)], { type }), { imageOrientation: orient });
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  ctx.drawImage(bmp, 0, 0);
  return { width: bmp.width, height: bmp.height, data: ctx.getImageData(0, 0, bmp.width, bmp.height).data };
}

/** @param {{ data: Uint8ClampedArray }} a @param {{ data: Uint8ClampedArray }} b */
function samePixels(a, b) {
  if (a.data.length !== b.data.length) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

/** @param {Uint8Array} bytes @param {string} name @param {import("../../src/core/findings.js").CleanOptions} opts */
function cleaned(bytes, name, opts) {
  const o = processFile(bytes, name, opts);
  assert(o.kind === "done", `processFile failed: ${o.kind !== "done" ? o.message : ""}`);
  if (o.kind !== "done") throw new Error();
  assert(o.check.clean, `not verified clean: ${JSON.stringify(o.check.remaining)} ${o.check.problems}`);
  return o.result.bytes;
}

test("JPEG: cleaned file decodes to identical pixels", async () => {
  const plain = await encode("image/jpeg", 0.9);
  const dirty = injectJpeg(plain, [app1Exif(sampleExif({ orientation: 1 })), app1Xmp(SAMPLE_XMP), com("secret")]);
  const out = cleaned(dirty, "a.jpg", { keepIcc: false, keepOrientation: true });
  assert(out.length < dirty.length, "smaller after cleaning");
  assert(samePixels(await decode(out, "image/jpeg"), await decode(plain, "image/jpeg")), "pixels differ");
});

test("JPEG: rotation flag survives cleaning and the browser still applies it", async () => {
  const plain = await encode("image/jpeg", 0.9);
  const dirty = injectJpeg(plain, [app1Exif(sampleExif({ orientation: 6 })), com("secret")]);
  const out = cleaned(dirty, "a.jpg", { keepIcc: true, keepOrientation: true });
  const shown = await decode(out, "image/jpeg", "from-image");
  assert(shown.width === H && shown.height === W, `expected ${H}×${W}, got ${shown.width}×${shown.height}`);
  assert(samePixels(shown, await decode(dirty, "image/jpeg", "from-image")), "pixels differ from the original");
  const off = cleaned(dirty, "a.jpg", { keepIcc: true, keepOrientation: false });
  const upright = await decode(off, "image/jpeg", "from-image");
  assert(upright.width === W, "with the option off, the flag is gone");
});

test("JPEG: a kept ICC profile still decodes", async () => {
  const plain = await encode("image/jpeg", 0.9);
  const dirty = injectJpeg(plain, [app2Icc(iccProfile()), app1Exif(sampleExif({ orientation: 1 }))]);
  const out = cleaned(dirty, "a.jpg", { keepIcc: true, keepOrientation: true });
  const d = await decode(out, "image/jpeg");
  assert(d.width === W && d.height === H, "decodes at full size");
});

test("PNG: cleaned file decodes to identical pixels", async () => {
  const plain = await encode("image/png");
  const dirty = injectPng(plain, [
    pngChunk("tEXt", textData("Author", "Jane Example")),
    pngChunk("iTXt", itxtData("XML:com.adobe.xmp", SAMPLE_XMP)),
    pngChunk("eXIf", sampleExif({ le: true, orientation: 1 })),
    pngChunk("tIME", new Uint8Array([0x07, 0xea, 3, 4, 10, 11, 12])),
  ]);
  const out = cleaned(dirty, "a.png", { keepIcc: true, keepOrientation: true });
  assert(samePixels(await decode(out, "image/png"), await decode(plain, "image/png")), "pixels differ");
});

test("WebP: cleaned file decodes to identical pixels", async () => {
  const plain = await encode("image/webp", 0.9);
  const dirty = extendWebp(plain, { exif: sampleExif({ orientation: 1 }), xmp: SAMPLE_XMP }, W, H);
  const before = await decode(dirty, "image/webp");
  const out = cleaned(dirty, "a.webp", { keepIcc: true, keepOrientation: true });
  const after = await decode(out, "image/webp");
  assert(after.width === W && after.height === H, "decodes at full size");
  assert(samePixels(after, before), "pixels differ");
  assert(samePixels(after, await decode(plain, "image/webp")), "pixels differ from the simple WebP");
});

run();
