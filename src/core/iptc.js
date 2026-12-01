/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Photoshop image resources (JPEG APP13) and the IPTC-IIM records inside them.
import { formatBytes, latin1, u16be, u32be, utf8 } from "./bytes.js";
import { finding, truncate } from "./findings.js";

/** @typedef {import("./findings.js").Finding} Finding */

/**
 * Split Photoshop "8BIM" resources.
 * @param {Uint8Array} b data after "Photoshop 3.0\0"
 * @returns {{ id: number, data: Uint8Array }[]}
 */
export function parsePhotoshop(b) {
  const out = [];
  let i = 0;
  while (i + 12 <= b.length && latin1(b, i, i + 4) === "8BIM") {
    const id = u16be(b, i + 4);
    const nameLen = b[i + 6];
    let p = i + 6 + 1 + nameLen;
    if ((1 + nameLen) % 2) p++; // the name is padded to an even length
    if (p + 4 > b.length) break;
    const size = u32be(b, p);
    const start = p + 4;
    if (start + size > b.length) break;
    out.push({ id, data: b.subarray(start, start + size) });
    i = start + size + (size % 2);
  }
  return out;
}

/**
 * IPTC-IIM datasets: 0x1C, record, dataset, 2-byte length, data.
 * @param {Uint8Array} b
 * @returns {{ record: number, dataset: number, value: string }[]}
 */
export function parseIptc(b) {
  const out = [];
  let i = 0;
  while (i + 5 <= b.length && b[i] === 0x1c) {
    const record = b[i + 1];
    const dataset = b[i + 2];
    const len = u16be(b, i + 3);
    if (len & 0x8000) break; // extended length: not used for text fields
    const data = b.subarray(i + 5, i + 5 + len);
    const s = utf8(data);
    out.push({ record, dataset, value: s.includes("�") ? latin1(data) : s });
    i += 5 + len;
  }
  return out;
}

/** @type {Record<number, [key: string, label: string, risk: import("./findings.js").Risk]>} */
const IPTC_FIELDS = {
  5: ["comment", "Title", "medium"],
  25: ["comment", "Keywords", "medium"],
  55: ["date", "Date created", "medium"],
  80: ["author", "By-line (author)", "medium"],
  90: ["place", "City", "high"],
  92: ["place", "Sublocation", "high"],
  95: ["place", "State or province", "high"],
  101: ["place", "Country", "high"],
  105: ["comment", "Headline", "medium"],
  110: ["author", "Credit", "medium"],
  115: ["author", "Source", "medium"],
  116: ["author", "Copyright", "medium"],
  118: ["author", "Contact", "high"],
  120: ["comment", "Caption", "medium"],
  122: ["author", "Caption writer", "medium"],
};

/**
 * @param {Uint8Array} b data after "Photoshop 3.0\0"
 * @returns {Finding[]}
 */
export function describePhotoshop(b) {
  const resources = parsePhotoshop(b);
  /** @type {Finding[]} */
  const out = [finding("iptc", "Photoshop / IPTC data", `${formatBytes(b.length)}, ${resources.length} item${resources.length === 1 ? "" : "s"}`, "medium", "IPTC")];
  for (const r of resources) {
    if (r.id === 0x0409 || r.id === 0x040c) {
      out.push(finding("thumbnail", "Photoshop thumbnail", `${formatBytes(r.data.length)}. A small copy of the photo`, "medium", "Photoshop"));
    }
    if (r.id !== 0x0404) continue;
    /** @type {Map<number, string[]>} */
    const values = new Map();
    for (const d of parseIptc(r.data)) {
      if (d.record !== 2 || !IPTC_FIELDS[d.dataset] || !d.value.trim()) continue;
      values.set(d.dataset, [...(values.get(d.dataset) ?? []), d.value.trim()]);
    }
    for (const [ds, list] of values) {
      const [key, label, risk] = IPTC_FIELDS[ds];
      out.push(finding(key, label, truncate(list.join(", ")), risk, "IPTC"));
    }
  }
  return out;
}
