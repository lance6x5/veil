/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOrientationTiff, describeTiff, parseTiff } from "../../src/core/exif.js";
import { buildJpeg, buildTiff, sampleExif } from "../fixtures/build.js";

const thumb = buildJpeg([]);

for (const le of [false, true]) {
  const order = le ? "little-endian (II)" : "big-endian (MM)";
  test(`EXIF ${order}: reads device, serials, dates, GPS and orientation`, () => {
    const t = parseTiff(sampleExif({ le, thumbnail: thumb }));
    assert.equal(t.littleEndian, le);
    assert.deepEqual(t.warnings, []);
    const { findings, orientation, thumbnail } = describeTiff(t);
    /** @param {string} label */
    const v = (label) => findings.find((f) => f.label === label)?.value;
    assert.equal(v("Device make"), "Acme");
    assert.equal(v("Device model"), "Phone 15 Pro");
    assert.equal(v("Camera serial number"), "SN-12345678");
    assert.equal(v("Lens serial number"), "LENS-0042");
    assert.equal(v("Lens"), "Wide 24mm f/1.8");
    assert.equal(v("Date taken"), "2026-03-04 09:08:07");
    assert.equal(v("Date modified"), "2026-03-04 10:11:12");
    assert.equal(v("Software"), "PhotoFixer 2.1");
    assert.equal(v("Artist"), "Jane Example");
    assert.equal(v("Location"), "41.8800° N, 87.6300° W");
    assert.equal(v("Altitude"), "181.0 m");
    assert.equal(v("Camera settings"), "1/120 s, f/1.8, ISO 100");
    assert.match(v("Maker notes") ?? "", /40 bytes/);
    assert.equal(orientation, 6);
    assert.deepEqual(thumbnail, thumb);
    assert.ok(findings.some((f) => f.key === "thumbnail"));
    assert.equal(findings.find((f) => f.key === "gps")?.risk, "high");
    assert.equal(findings.find((f) => f.key === "serial")?.risk, "high");
  });
}

test("EXIF: southern and eastern hemispheres are signed", () => {
  const t = parseTiff(buildTiff({
    le: true,
    gps: [
      { tag: 1, type: 2, value: "S" }, { tag: 2, type: 5, value: [33, 1, 52, 1, 0, 1] },
      { tag: 3, type: 2, value: "E" }, { tag: 4, type: 5, value: [151, 1, 12, 1, 0, 1] },
    ],
  }));
  const loc = describeTiff(t).findings.find((f) => f.label === "Location");
  assert.equal(loc?.value, "33.8667° S, 151.2000° E");
});

test("EXIF: bad headers throw; loops and bad offsets become warnings", () => {
  assert.throws(() => parseTiff(new Uint8Array([1, 2, 3])));
  assert.throws(() => parseTiff(new Uint8Array([0x4d, 0x4d, 0, 43, 0, 0, 0, 8])));
  // IFD0 whose next-IFD pointer points back at itself.
  const b = buildTiff({ ifd0: [{ tag: 0x010f, type: 2, value: "Acme" }] });
  new DataView(b.buffer).setUint32(8 + 2 + 12, 8, false);
  const t = parseTiff(b);
  assert.equal(t.ifd0.get(0x010f)?.value, "Acme");
  assert.ok(t.warnings.length > 0);
  // An entry pointing far outside the block is skipped.
  const c = buildTiff({ ifd0: [{ tag: 0x010f, type: 2, value: "A long make name" }] });
  new DataView(c.buffer).setUint32(8 + 2 + 8, 99999, false);
  assert.equal(parseTiff(c).ifd0.size, 0);
});

test("buildOrientationTiff makes a valid one-tag EXIF block", () => {
  for (let o = 1; o <= 8; o++) {
    const t = parseTiff(buildOrientationTiff(o));
    const d = describeTiff(t);
    assert.equal(d.orientation, o);
    assert.deepEqual(d.findings.map((f) => f.key), ["orientation"]);
    assert.equal(t.ifd1.size, 0);
  }
});
