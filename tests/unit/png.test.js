/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPng, cleanPng, inspectPng, parsePng } from "../../src/core/png.js";
import { processFile } from "../../src/core/scrub.js";
import { ascii } from "../../src/core/bytes.js";
import { injectPng, itxtData, pngChunk, sampleExif, SAMPLE_XMP, textData, tinyPng } from "../fixtures/build.js";

function richPng({ orientation = 1 } = {}) {
  return injectPng(tinyPng(), [
    pngChunk("iCCP", ascii("sRGB built-in\0\0\x78\x01")),
    pngChunk("sRGB", new Uint8Array([0])),
    pngChunk("gAMA", new Uint8Array([0, 0, 0xb1, 0x8f])),
    pngChunk("tEXt", textData("Author", "Jane Example")),
    pngChunk("tEXt", textData("Software", "PhotoFixer 2.1")),
    pngChunk("zTXt", ascii("Comment\0\0\x78\x01abc")),
    pngChunk("iTXt", itxtData("XML:com.adobe.xmp", SAMPLE_XMP)),
    pngChunk("eXIf", sampleExif({ le: true, orientation })),
    pngChunk("tIME", new Uint8Array([0x07, 0xea, 3, 4, 10, 11, 12])),
    pngChunk("caBX", new Uint8Array(20)),
  ]);
}

/** @param {Uint8Array} b */
const types = (b) => parsePng(b).chunks.map((c) => c.type);
/** @param {Uint8Array} b */
const idat = (b) => parsePng(b).chunks.filter((c) => c.type === "IDAT").map((c) => [...c.data]);

test("PNG inspect: text, XMP, EXIF GPS, time, ICC, C2PA", () => {
  const f = inspectPng(richPng()).findings;
  assert.equal(f.find((x) => x.label === "Author")?.value, "Jane Example");
  assert.equal(f.find((x) => x.label === "Software" && x.source === "PNG text")?.value, "PhotoFixer 2.1");
  assert.ok(f.some((x) => x.source === "XMP" && x.label === "Location"));
  assert.equal(f.find((x) => x.source === "EXIF" && x.label === "Location")?.value, "41.8800° N, 87.6300° W");
  assert.equal(f.find((x) => x.label === "Last modified")?.value, "2026-03-04 10:11:12 UTC");
  assert.match(f.find((x) => x.key === "icc")?.value ?? "", /^sRGB built-in/);
  assert.ok(f.some((x) => /C2PA/.test(x.label)));
});

test("PNG clean: drops text/eXIf/tIME, keeps color chunks, image data and CRCs intact", () => {
  const src = richPng();
  const out = cleanPng(src).bytes;
  assert.deepEqual(types(out), ["IHDR", "iCCP", "sRGB", "gAMA", "IDAT", "IEND"]);
  assert.deepEqual(idat(out), idat(src));
  assert.deepEqual(checkPng(out), []);
  assert.ok(parsePng(out).chunks.every((c) => c.crcOk));
  assert.deepEqual(inspectPng(out).findings.map((x) => x.key), ["icc"]);
});

test("PNG clean: ICC can be removed too", () => {
  const out = cleanPng(richPng(), { keepIcc: false }).bytes;
  assert.ok(!types(out).includes("iCCP"));
  assert.deepEqual(inspectPng(out).findings, []);
});

test("PNG clean: a rotated photo keeps only its rotation, before IDAT", () => {
  const out = cleanPng(richPng({ orientation: 8 })).bytes;
  assert.deepEqual(types(out), ["IHDR", "iCCP", "sRGB", "gAMA", "eXIf", "IDAT", "IEND"]);
  const r = inspectPng(out);
  assert.equal(r.orientation, 8);
  assert.deepEqual(r.findings.map((x) => x.key).sort(), ["icc", "orientation"]);
  assert.deepEqual(checkPng(out), []);
  const off = cleanPng(richPng({ orientation: 8 }), { keepOrientation: false }).bytes;
  assert.ok(!types(off).includes("eXIf"));
});

test("PNG: processFile verifies clean; corrupt CRCs are reported", () => {
  const o = processFile(richPng(), "shot.png", {});
  assert.equal(o.kind, "done");
  if (o.kind === "done") {
    assert.equal(o.check.clean, true);
    assert.equal(o.outName, "shot-clean.png");
  }
  const broken = tinyPng();
  broken[8 + 12 + 13 - 1] ^= 0xff; // a byte inside IHDR's CRC
  assert.equal(checkPng(broken).length, 1);
});
