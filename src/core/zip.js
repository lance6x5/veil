/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// A store-only zip writer for the browser (photos are already compressed,
// so deflating them again saves almost nothing). UTF-8 names. Timestamps
// are set to 1980-01-01 so the archive doesn't record when you cleaned.
import { concat } from "./bytes.js";
import { crc32 } from "./crc32.js";

/**
 * @param {{ name: string, data: Uint8Array }[]} entries
 * @returns {Uint8Array}
 */
export function zipStore(entries) {
  const enc = new TextEncoder();
  /** @type {Uint8Array[]} */
  const parts = [];
  /** @type {Uint8Array[]} */
  const central = [];
  let offset = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  for (const { name, data } of entries) {
    const nameBytes = enc.encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, 0, true);
    lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    const head = new Uint8Array(46);
    const hv = new DataView(head.buffer);
    hv.setUint32(0, 0x02014b50, true);
    hv.setUint16(4, 20, true);
    hv.setUint16(6, 20, true);
    hv.setUint16(8, 0x0800, true);
    hv.setUint16(10, 0, true);
    hv.setUint16(12, 0, true);
    hv.setUint16(14, DOS_DATE, true);
    hv.setUint32(16, crc, true);
    hv.setUint32(20, data.length, true);
    hv.setUint32(24, data.length, true);
    hv.setUint16(28, nameBytes.length, true);
    hv.setUint32(42, offset, true);
    parts.push(local, nameBytes, data);
    central.push(head, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const cd = concat(central);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cd.length, true);
  ev.setUint32(16, offset, true);
  if (offset + cd.length > 0xffffffff || entries.length > 0xffff) throw new Error("Too much for one zip: download in smaller batches.");
  return concat([...parts, cd, end]);
}

/**
 * Names that are unique within one zip: "a.jpg", "a (2).jpg", ...
 * @param {string[]} names
 */
export function uniqueNames(names) {
  const used = new Set();
  return names.map((n) => {
    let candidate = n;
    for (let k = 2; used.has(candidate.toLowerCase()); k++) candidate = n.replace(/(\.[^.]*)?$/, (ext) => ` (${k})${ext}`);
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
