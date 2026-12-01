/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// What a file holds, in plain language.

/** @typedef {"high" | "medium" | "low"} Risk */
/**
 * One thing found inside a file.
 * key: a stable id ("gps", "serial", "make", ...); label and value are for people;
 * source: where it was found ("EXIF", "XMP", "IPTC", "PNG text", ...).
 * @typedef {{ key: string, label: string, value: string, risk: Risk, source: string }} Finding
 */

/**
 * @param {string} key @param {string} label @param {string} value @param {Risk} risk @param {string} source
 * @returns {Finding}
 */
export function finding(key, label, value, risk, source) {
  return { key, label, value, risk, source };
}

/** Shorten long text for display. @param {string} s @param {number} [n] */
export function truncate(s, n = 160) {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

/** "41.8800° N, 87.6300° W". @param {number} lat @param {number} lon */
export function formatLatLon(lat, lon) {
  return `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? "W" : "E"}`;
}

/** "2024:05:01 14:22:10" -> "2024-05-01 14:22:10". @param {string} s */
export function formatExifDate(s) {
  return s.replace(/^(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3").trim();
}

/** Risk order for sorting: high first. @param {Finding} a @param {Finding} b */
export function byRisk(a, b) {
  const order = { high: 0, medium: 1, low: 2 };
  return order[a.risk] - order[b.risk];
}

/**
 * keepIcc: keep the color profile (default true).
 * keepOrientation: write back a one-tag EXIF block with the rotation flag
 * when the original isn't upright (default true).
 * @typedef {{ keepIcc?: boolean, keepOrientation?: boolean }} CleanOptions
 */
/**
 * removed: what was taken out, grouped by kind; kept: what was deliberately left in.
 * @typedef {{ bytes: Uint8Array, removed: { label: string, bytes: number }[], kept: string[] }} CleanResult
 */
/**
 * @typedef {{ findings: Finding[], orientation: number, thumbnails: Uint8Array[], warnings: string[] }} Inspection
 */

/** Collects removed parts, grouped by label. */
export class RemovedList {
  constructor() {
    /** @type {Map<string, number>} */
    this.map = new Map();
  }
  /** @param {string} label @param {number} bytes */
  add(label, bytes) {
    this.map.set(label, (this.map.get(label) ?? 0) + bytes);
  }
  list() {
    return [...this.map].map(([label, bytes]) => ({ label, bytes }));
  }
}
