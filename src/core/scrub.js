/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// One entry point for the app: recognize a file, describe what's inside,
// clean it, and check the result by reading it again.
import { latin1, startsWith } from "./bytes.js";
import { byRisk } from "./findings.js";
import { checkJpeg, cleanJpeg, inspectJpeg, isJpeg } from "./jpeg.js";
import { checkPng, cleanPng, inspectPng, isPng } from "./png.js";
import { checkWebp, cleanWebp, inspectWebp, isWebp } from "./webp.js";

/** @typedef {import("./findings.js").Finding} Finding */
/** @typedef {import("./findings.js").CleanOptions} CleanOptions */
/** @typedef {import("./findings.js").CleanResult} CleanResult */
/** @typedef {import("./findings.js").Inspection} Inspection */
/** @typedef {"jpeg" | "png" | "webp"} Format */
/**
 * clean: nothing is left but what the options keep.
 * remaining: findings still in the output that aren't allowed, with why.
 * @typedef {{ clean: boolean, remaining: { finding: Finding, why: string }[], problems: string[], after: Inspection }} Verification
 */
/**
 * @typedef {{ kind: "done", format: Format, label: string, before: Inspection, result: CleanResult, check: Verification, outName: string }
 *   | { kind: "unsupported", label: string, message: string }
 *   | { kind: "error", label: string, message: string }} Outcome
 */

export const FORMAT_LABEL = { jpeg: "JPEG", png: "PNG", webp: "WebP" };
const EXT = { jpeg: ".jpg", png: ".png", webp: ".webp" };

/**
 * Recognize a file from its first bytes (falling back to the name).
 * @param {Uint8Array} b @param {string} [name]
 * @returns {{ format: Format | null, label: string }}
 */
export function sniff(b, name = "") {
  if (isJpeg(b)) return { format: "jpeg", label: "JPEG" };
  if (isPng(b)) return { format: "png", label: "PNG" };
  if (isWebp(b)) return { format: "webp", label: "WebP" };
  if (startsWith(b, "ftyp", 4)) {
    const brands = latin1(b, 8, Math.min(b.length, 8 + 32));
    if (/avi[fs]/.test(brands)) return { format: null, label: "AVIF" };
    if (/hei[cxms]|hev[cx]|mif1|msf1/.test(brands)) return { format: null, label: "HEIC/HEIF" };
    if (/crx /.test(brands)) return { format: null, label: "Canon RAW (CR3)" };
    return { format: null, label: "Video (MP4/MOV)" };
  }
  if (startsWith(b, "GIF8")) return { format: null, label: "GIF" };
  if (startsWith(b, "BM")) return { format: null, label: "BMP" };
  if (startsWith(b, "II*\0") || startsWith(b, "MM\0*")) {
    const raw = /\.(dng|cr[23]|nef|nrw|arw|sr[f2w]|orf|rw[2l]|pef|raf|3fr|erf|kdc|mrw)$/i.exec(name);
    return { format: null, label: raw ? `Camera RAW (${raw[1].toUpperCase()})` : "TIFF" };
  }
  if (startsWith(b, "%PDF")) return { format: null, label: "PDF" };
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name);
  return { format: null, label: ext ? `.${ext[1].toLowerCase()} file` : "Unknown file type" };
}

/** @param {Uint8Array} b @param {Format} f @returns {Inspection} */
export function inspect(b, f) {
  const r = f === "jpeg" ? inspectJpeg(b) : f === "png" ? inspectPng(b) : inspectWebp(b);
  r.findings.sort(byRisk);
  return r;
}

/** @param {Uint8Array} b @param {Format} f @param {CleanOptions} opts @returns {CleanResult} */
export function clean(b, f, opts) {
  return f === "jpeg" ? cleanJpeg(b, opts) : f === "png" ? cleanPng(b, opts) : cleanWebp(b, opts);
}

/**
 * Read the cleaned file again and say what's left.
 * @param {Uint8Array} b @param {Format} f @param {CleanOptions} opts
 * @returns {Verification}
 */
export function verify(b, f, { keepIcc = true, keepOrientation = true } = {}) {
  const problems = f === "jpeg" ? checkJpeg(b) : f === "png" ? checkPng(b) : checkWebp(b);
  /** @type {Inspection} */
  let after = { findings: [], orientation: 1, thumbnails: [], warnings: [] };
  try {
    after = inspect(b, f);
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
  }
  const remaining = [];
  for (const x of after.findings) {
    if (x.key === "icc" && keepIcc) continue;
    if (x.key === "orientation" && keepOrientation) continue;
    remaining.push({
      finding: x,
      why: x.key === "other-chunk" && x.risk === "low" ? "Kept: this kind of data is needed to show the picture." : "Still present after cleaning.",
    });
  }
  return { clean: remaining.length === 0 && problems.length === 0, remaining, problems, after };
}

/** "IMG_1.jpg" -> "IMG_1-clean.jpg". @param {string} name @param {Format} f */
export function cleanName(name, f) {
  const m = /^(.*?)(\.[^./\\]+)?$/.exec(name) ?? ["", name, ""];
  const base = m[1] || "photo";
  return `${base}-clean${m[2] ?? EXT[f]}`;
}

/**
 * Everything for one file.
 * @param {Uint8Array} bytes @param {string} name @param {CleanOptions} opts
 * @returns {Outcome}
 */
export function processFile(bytes, name, opts) {
  const { format, label } = sniff(bytes, name);
  if (!format) {
    return {
      kind: "unsupported",
      label,
      message: /HEIC/.test(label)
        ? "HEIC photos can't be cleaned here yet. Save or export the photo as JPEG first (on an iPhone: Settings, Camera, Formats, Most Compatible), then add the JPEG."
        : `${label} files can't be cleaned here. Veil cleans JPEG, PNG and WebP photos.`,
    };
  }
  try {
    const before = inspect(bytes, format);
    const result = clean(bytes, format, opts);
    const check = verify(result.bytes, format, opts);
    return { kind: "done", format, label, before, result, check, outName: cleanName(name, format) };
  } catch (err) {
    return { kind: "error", label, message: err instanceof Error ? err.message : String(err) };
  }
}
