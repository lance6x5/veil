/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { crc32 } from "../../src/core/crc32.js";
import { uniqueNames, zipStore } from "../../src/core/zip.js";

test("crc32 matches the standard check value and Node's zlib", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const data = new Uint8Array(10000).map((_, i) => (i * 31) & 0xff);
  assert.equal(crc32(data), zlib.crc32(data));
});

/** A minimal zip reader that walks the central directory. @param {Uint8Array} z */
function unzip(z) {
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const eocd = z.length - 22;
  assert.equal(dv.getUint32(eocd, true), 0x06054b50);
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(dv.getUint32(p, true), 0x02014b50);
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen));
    assert.equal(dv.getUint32(local, true), 0x04034b50);
    assert.equal(dv.getUint32(local + 14, true), crc, "local and central CRC agree");
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = z.slice(start, start + size);
    assert.equal(method, 0);
    assert.equal(crc32(data), crc);
    out.push({ name, data });
    p += 46 + nameLen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  assert.equal(p, eocd, "central directory ends at the end record");
  return out;
}

test("zip round-trips names (UTF-8) and bytes", () => {
  const entries = [
    { name: "IMG_0001-clean.jpg", data: new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]) },
    { name: "café-clean.png", data: new Uint8Array(5000).map((_, i) => i & 0xff) },
    { name: "empty.webp", data: new Uint8Array(0) },
  ];
  const back = unzip(zipStore(entries));
  assert.deepEqual(back.map((e) => e.name), entries.map((e) => e.name));
  back.forEach((e, i) => assert.deepEqual(e.data, entries[i].data));
});

test("uniqueNames avoids clashes in one zip", () => {
  assert.deepEqual(uniqueNames(["a-clean.jpg", "a-clean.jpg", "A-clean.jpg", "b"]), ["a-clean.jpg", "a-clean (2).jpg", "A-clean (3).jpg", "b"]);
});
