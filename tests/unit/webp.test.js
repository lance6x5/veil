/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkWebp, cleanWebp, FLAG, inspectWebp, parseWebp } from "../../src/core/webp.js";
import { processFile } from "../../src/core/scrub.js";
import { u32le } from "../../src/core/bytes.js";
import { buildWebp, iccProfile, riffChunk, sampleExif, SAMPLE_XMP, vp8x } from "../fixtures/build.js";

// Odd-sized chunks on purpose, to exercise RIFF padding.
const VP8 = riffChunk("VP8 ", new Uint8Array(37).map((_, i) => (i * 7) & 0xff));
const XMP = SAMPLE_XMP.length % 2 ? SAMPLE_XMP : SAMPLE_XMP + " ";
function richWebp({ icc = true } = {}) {
  const chunks = [vp8x(FLAG.exif | FLAG.xmp | (icc ? FLAG.icc : 0), 16, 16)];
  if (icc) chunks.push(riffChunk("ICCP", iccProfile("Display P3")));
  chunks.push(VP8, riffChunk("EXIF", sampleExif()), riffChunk("XMP ", new TextEncoder().encode(XMP)), riffChunk("ABCD", new Uint8Array(3)));
  return buildWebp(chunks);
}

test("WebP inspect: EXIF and XMP findings, odd-size chunks parse", () => {
  const src = richWebp();
  assert.deepEqual(checkWebp(src), []);
  const f = inspectWebp(src).findings;
  assert.equal(f.filter((x) => x.label === "Location").length, 2);
  assert.equal(f.find((x) => x.label === "Camera serial number")?.value, "SN-12345678");
  assert.ok(f.some((x) => x.key === "icc"));
  assert.ok(f.some((x) => x.key === "other-chunk"));
});

test("WebP clean: chunks removed, RIFF size and VP8X flags fixed, VP8 data identical", () => {
  const src = richWebp();
  const out = cleanWebp(src).bytes;
  const p = parseWebp(out);
  const before = parseWebp(src);
  assert.deepEqual(p.chunks.map((c) => c.type), ["VP8X", "ICCP", "VP8 "]);
  assert.equal(u32le(out, 4), out.length - 8);
  const flags = p.chunks[0].data[0];
  assert.equal(flags & FLAG.exif, 0);
  assert.equal(flags & FLAG.xmp, 0);
  assert.equal(flags & FLAG.icc, FLAG.icc);
  assert.deepEqual(p.chunks[0].data.subarray(1), before.chunks[0].data.subarray(1), "canvas size unchanged");
  const vp8Before = before.chunks.find((c) => c.type === "VP8 ");
  assert.deepEqual(out.subarray(p.chunks[2].start, p.chunks[2].end), src.subarray(vp8Before?.start, vp8Before?.end));
  assert.deepEqual(checkWebp(out), []);
  assert.deepEqual(inspectWebp(out).findings.map((x) => x.key), ["icc"]);
});

test("WebP clean: removing ICC clears its flag", () => {
  const out = cleanWebp(richWebp(), { keepIcc: false }).bytes;
  const p = parseWebp(out);
  assert.deepEqual(p.chunks.map((c) => c.type), ["VP8X", "VP8 "]);
  assert.equal(p.chunks[0].data[0] & FLAG.icc, 0);
  assert.deepEqual(checkWebp(out), []);
});

test("WebP: processFile verifies clean", () => {
  const o = processFile(richWebp(), "a.webp", {});
  assert.equal(o.kind, "done");
  if (o.kind === "done") assert.equal(o.check.clean, true);
});
