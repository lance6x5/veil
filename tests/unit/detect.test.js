/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ascii, concat } from "../../src/core/bytes.js";
import { cleanName, processFile, sniff } from "../../src/core/scrub.js";
import { describeXmp, parseXmpCoordinate, xmpValue } from "../../src/core/xmp.js";

test("sniff recognizes HEIC, AVIF, GIF, TIFF/RAW and they aren't cleaned", () => {
  const ftyp = (/** @type {string} */ brand) => concat([new Uint8Array([0, 0, 0, 24]), ascii(`ftyp${brand}\0\0\0\0mif1${brand}`)]);
  assert.equal(sniff(ftyp("heic")).label, "HEIC/HEIF");
  assert.equal(sniff(ftyp("avif")).label, "AVIF");
  assert.equal(sniff(ascii("GIF89a....")).label, "GIF");
  assert.equal(sniff(ascii("II*\0abcd"), "x.DNG").label, "Camera RAW (DNG)");
  const o = processFile(ftyp("heic"), "IMG_1.HEIC", {});
  assert.equal(o.kind, "unsupported");
  assert.match(o.kind === "unsupported" ? o.message : "", /HEIC/);
  assert.equal(processFile(ascii("hello"), "notes.txt", {}).kind, "unsupported");
});

test("cleanName adds -clean before the extension", () => {
  assert.equal(cleanName("a.b.jpg", "jpeg"), "a.b-clean.jpg");
  assert.equal(cleanName("photo", "png"), "photo-clean.png");
});

test("XMP values: attributes, elements, lists and entities", () => {
  const x = `<r a:B="1 &amp; 2"><c:D>x</c:D><dc:subject><rdf:Bag><rdf:li>one</rdf:li><rdf:li>two</rdf:li></rdf:Bag></dc:subject></r>`;
  assert.equal(xmpValue(x, "a:B"), "1 & 2");
  assert.equal(xmpValue(x, "c:D"), "x");
  assert.equal(xmpValue(x, "dc:subject"), "one, two");
  assert.equal(parseXmpCoordinate("41,52.8N"), 41.88);
  assert.equal(parseXmpCoordinate("87,37,48W"), -(87 + 37 / 60 + 48 / 3600));
  assert.ok(describeXmp(`<x xmpMM:History="h"/>`).some((f) => f.key === "history"));
});
