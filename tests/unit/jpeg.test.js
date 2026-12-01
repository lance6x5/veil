/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkJpeg, cleanJpeg, imageBytes, inspectJpeg, parseJpeg } from "../../src/core/jpeg.js";
import { describeTiff, parseTiff } from "../../src/core/exif.js";
import { processFile } from "../../src/core/scrub.js";
import { ascii } from "../../src/core/bytes.js";
import {
  app0Jfif, app13Iptc, app1Exif, app1Xmp, app2Icc, buildJpeg, com, iccProfile, sampleExif, segment, SAMPLE_XMP,
} from "../fixtures/build.js";

const thumb = buildJpeg([]);
/** @param {{ le?: boolean, orientation?: number }} [o] */
function richJpeg({ le = false, orientation = 6 } = {}) {
  return buildJpeg(
    [
      app0Jfif(2),
      app1Exif(sampleExif({ le, orientation, thumbnail: thumb })),
      app1Xmp(SAMPLE_XMP),
      app2Icc(iccProfile("Display P3")),
      segment(0xe2, ascii("MPF\0MM\0*")),
      app13Iptc(),
      com("Taken at home"),
      segment(0xeb, ascii("JP\0\0junk")),
      segment(0xee, new Uint8Array([0x41, 0x64, 0x6f, 0x62, 0x65, 0, 0x64, 0, 0, 0, 0, 1])),
    ],
    undefined,
    new Uint8Array(500).fill(9),
  );
}

/** @param {Uint8Array} b */
const markers = (b) => parseJpeg(b).segments.map((s) => s.marker);
/** @param {import("../../src/core/findings.js").Finding[]} f @param {string} label */
const val = (f, label) => f.find((x) => x.label === label)?.value;

test("JPEG inspect: finds EXIF, GPS, serials, XMP, IPTC, comment, ICC, MPF, thumbnails, trailer", () => {
  const r = inspectJpeg(richJpeg());
  const f = r.findings;
  assert.equal(r.orientation, 6);
  assert.equal(f.filter((x) => x.label === "Location").length, 2, "EXIF and XMP locations");
  assert.ok(f.every((x) => x.label !== "Location" || x.value === "41.8800° N, 87.6300° W"));
  assert.equal(val(f, "Camera serial number"), "SN-12345678");
  assert.equal(f.find((x) => x.source === "XMP" && x.key === "software")?.value, "PhotoFixer 2.1");
  assert.equal(f.find((x) => x.source === "XMP" && x.key === "author")?.value, "Jane Example");
  assert.equal(val(f, "City"), "Chicago");
  assert.equal(val(f, "Caption"), "At the lake");
  assert.equal(val(f, "Comment"), "Taken at home");
  assert.match(val(f, "Color profile") ?? "", /^Display P3, RGB/);
  assert.ok(f.some((x) => x.key === "mpf"));
  assert.ok(f.some((x) => x.key === "other-app" && /APP11/.test(x.label)));
  assert.equal(f.filter((x) => x.key === "thumbnail").length, 2, "EXIF and JFIF thumbnails");
  assert.ok(f.some((x) => x.key === "trailer"));
  assert.equal(r.thumbnails.length, 1);
});

for (const le of [false, true]) {
  test(`JPEG clean (${le ? "little" : "big"}-endian EXIF): metadata gone, image bytes identical, orientation kept`, () => {
    const src = richJpeg({ le });
    const out = cleanJpeg(src).bytes;
    assert.deepEqual(imageBytes(out), imageBytes(src), "DQT/SOF/DHT/SOS/entropy data unchanged");
    assert.ok(imageBytes(src).length > 100);
    assert.deepEqual(checkJpeg(out), []);
    // SOI, JFIF, new EXIF, ICC, Adobe, then the image segments.
    assert.deepEqual(markers(out).slice(0, 5), [0xd8, 0xe0, 0xe1, 0xe2, 0xee]);
    const r = inspectJpeg(out);
    assert.deepEqual(r.findings.map((x) => x.key).sort(), ["icc", "orientation"]);
    assert.equal(r.orientation, 6);
    assert.equal(r.thumbnails.length, 0);
    // The new EXIF block is the 32-byte minimal one.
    const seg = parseJpeg(out).segments.find((s) => s.marker === 0xe1);
    assert.ok(seg);
    assert.equal(seg.payloadEnd - seg.payloadStart, 32);
    assert.equal(describeTiff(parseTiff(out.subarray(seg.payloadStart + 6, seg.payloadEnd))).orientation, 6);
    // The JFIF header lost its thumbnail.
    const jfif = parseJpeg(out).segments[1];
    assert.equal(jfif.payloadEnd - jfif.payloadStart, 14);
    assert.ok(out.length < src.length);
  });
}

test("JPEG clean options: remove ICC, remove rotation", () => {
  const src = richJpeg();
  const out = cleanJpeg(src, { keepIcc: false, keepOrientation: false }).bytes;
  assert.deepEqual(markers(out).filter((m) => m >= 0xe1 && m <= 0xed), []);
  assert.deepEqual(inspectJpeg(out).findings, []);
  assert.deepEqual(imageBytes(out), imageBytes(src));
});

test("JPEG clean: upright photos get no new EXIF block", () => {
  const out = cleanJpeg(richJpeg({ orientation: 1 })).bytes;
  assert.ok(!markers(out).includes(0xe1));
});

test("JPEG clean is idempotent and segment lengths stay valid", () => {
  const once = cleanJpeg(richJpeg()).bytes;
  assert.deepEqual(cleanJpeg(once).bytes, once);
  const p = parseJpeg(once);
  assert.ok(p.complete);
  assert.equal(p.trailer.length, 0);
});

test("JPEG: processFile verifies clean and names the output", () => {
  const o = processFile(richJpeg(), "IMG_0001.JPG", { keepIcc: true, keepOrientation: true });
  assert.equal(o.kind, "done");
  if (o.kind !== "done") return;
  assert.equal(o.check.clean, true);
  assert.equal(o.outName, "IMG_0001-clean.JPG");
  assert.ok(o.result.removed.some((r) => /EXIF/.test(r.label)));
  assert.ok(o.result.removed.some((r) => r.label === "Data after the picture" && r.bytes === 500));
  // With the rotation option off, a leftover orientation would count.
  const off = processFile(o.result.bytes, "x.jpg", { keepOrientation: false });
  assert.equal(off.kind === "done" && off.check.clean, true);
});

test("JPEG: damaged files give an error, not a crash", () => {
  const bad = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x40, 0x00, 1, 2]);
  assert.throws(() => parseJpeg(bad));
  assert.equal(processFile(bad, "x.jpg", {}).kind, "error");
});
