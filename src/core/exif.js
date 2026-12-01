/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// EXIF reader: the TIFF structure inside EXIF blocks (IFD0, Exif IFD, GPS IFD,
// Interop IFD and IFD1 with its thumbnail), in either byte order. Also writes
// the one-tag EXIF block used to keep a photo's rotation after cleaning.
import { formatBytes, jpegDimensions, latin1, utf8 } from "./bytes.js";
import { finding, formatExifDate, formatLatLon, truncate } from "./findings.js";

/** @typedef {import("./findings.js").Finding} Finding */
/**
 * value: string for ASCII; Uint8Array for BYTE/UNDEFINED; number[] otherwise
 * (rationals as num/den).
 * @typedef {{ tag: number, type: number, count: number, value: string | Uint8Array | number[] }} TiffEntry
 */
/** @typedef {Map<number, TiffEntry>} Ifd */
/**
 * @typedef {{
 *   littleEndian: boolean,
 *   ifd0: Ifd, exif: Ifd, gps: Ifd, interop: Ifd, ifd1: Ifd,
 *   thumbnail: Uint8Array | null,
 *   warnings: string[],
 * }} Tiff
 */

// Bytes per value for each TIFF type (1 BYTE ... 12 DOUBLE).
const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

export const TAG = {
  ImageDescription: 0x010e, Make: 0x010f, Model: 0x0110, Orientation: 0x0112,
  Software: 0x0131, DateTime: 0x0132, Artist: 0x013b, HostComputer: 0x013c,
  Compression: 0x0103, ThumbOffset: 0x0201, ThumbLength: 0x0202,
  Copyright: 0x8298, ExifIfd: 0x8769, GpsIfd: 0x8825, InteropIfd: 0xa005,
  ExposureTime: 0x829a, FNumber: 0x829d, Iso: 0x8827,
  DateTimeOriginal: 0x9003, DateTimeDigitized: 0x9004, OffsetTimeOriginal: 0x9011,
  FocalLength: 0x920a, MakerNote: 0x927c, UserComment: 0x9286,
  ImageUniqueId: 0xa420, OwnerName: 0xa430, BodySerial: 0xa431,
  LensMake: 0xa433, LensModel: 0xa434, LensSerial: 0xa435, CameraSerial: 0xc62f,
  XpTitle: 0x9c9b, XpComment: 0x9c9c, XpAuthor: 0x9c9d, XpKeywords: 0x9c9e, XpSubject: 0x9c9f,
};

const GPS = { LatRef: 1, Lat: 2, LonRef: 3, Lon: 4, AltRef: 5, Alt: 6, TimeStamp: 7, Speed: 0x0d, ImgDirection: 0x11, DateStamp: 0x1d };

/**
 * Parse a TIFF structure (an EXIF block without its "Exif\0\0" prefix).
 * Throws if the header is wrong; damaged directories become warnings.
 * @param {Uint8Array} b
 * @returns {Tiff}
 */
export function parseTiff(b) {
  if (b.length < 8) throw new Error("EXIF block is too short");
  let le;
  if (b[0] === 0x49 && b[1] === 0x49) le = true;
  else if (b[0] === 0x4d && b[1] === 0x4d) le = false;
  else throw new Error("EXIF block has no byte-order mark");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint16(2, le) !== 42) throw new Error("EXIF block has a bad TIFF header");

  /** @type {string[]} */
  const warnings = [];
  /** @type {Set<number>} */
  const seen = new Set();

  /** @param {number} type @param {number} count @param {number} at */
  const readValue = (type, count, at) => {
    if (type === 2) {
      const raw = b.subarray(at, at + count);
      const nul = raw.indexOf(0);
      const bytes = nul >= 0 ? raw.subarray(0, nul) : raw;
      // EXIF says ASCII, but phones write UTF-8; fall back to Latin-1.
      const text = utf8(bytes);
      return text.includes("�") ? latin1(bytes) : text;
    }
    if (type === 1 || type === 6 || type === 7) return b.slice(at, at + count);
    /** @type {number[]} */
    const out = [];
    const size = TYPE_SIZE[type];
    for (let k = 0; k < count; k++) {
      const p = at + k * size;
      switch (type) {
        case 3: out.push(dv.getUint16(p, le)); break;
        case 4: out.push(dv.getUint32(p, le)); break;
        case 5: out.push(dv.getUint32(p, le) / dv.getUint32(p + 4, le)); break;
        case 8: out.push(dv.getInt16(p, le)); break;
        case 9: out.push(dv.getInt32(p, le)); break;
        case 10: out.push(dv.getInt32(p, le) / dv.getInt32(p + 4, le)); break;
        case 11: out.push(dv.getFloat32(p, le)); break;
        case 12: out.push(dv.getFloat64(p, le)); break;
      }
    }
    return out;
  };

  /**
   * @param {number} offset @param {string} name
   * @returns {{ entries: Ifd, next: number }}
   */
  const readIfd = (offset, name) => {
    /** @type {Ifd} */
    const entries = new Map();
    if (!offset) return { entries, next: 0 };
    if (seen.has(offset) || offset + 2 > b.length) {
      warnings.push(`${name} points outside the EXIF block`);
      return { entries, next: 0 };
    }
    seen.add(offset);
    let n = dv.getUint16(offset, le);
    const room = Math.floor((b.length - offset - 2) / 12);
    if (n > room) {
      warnings.push(`${name} is cut short`);
      n = room;
    }
    for (let i = 0; i < n; i++) {
      const e = offset + 2 + i * 12;
      const tag = dv.getUint16(e, le);
      const type = dv.getUint16(e + 2, le);
      const count = dv.getUint32(e + 4, le);
      const size = TYPE_SIZE[type];
      if (!size) continue;
      const total = size * count;
      const at = total <= 4 ? e + 8 : dv.getUint32(e + 8, le);
      if (at + total > b.length) {
        warnings.push(`${name} tag 0x${tag.toString(16)} points outside the EXIF block`);
        continue;
      }
      entries.set(tag, { tag, type, count, value: readValue(type, count, at) });
    }
    const nextAt = offset + 2 + n * 12;
    return { entries, next: nextAt + 4 <= b.length ? dv.getUint32(nextAt, le) : 0 };
  };

  /** @param {Ifd} ifd @param {number} tag */
  const pointer = (ifd, tag) => {
    const v = ifd.get(tag)?.value;
    return Array.isArray(v) ? v[0] : 0;
  };

  const first = readIfd(dv.getUint32(4, le), "IFD0");
  const ifd0 = first.entries;
  const exif = readIfd(pointer(ifd0, TAG.ExifIfd), "Exif IFD").entries;
  const gps = readIfd(pointer(ifd0, TAG.GpsIfd), "GPS IFD").entries;
  const interop = readIfd(pointer(exif, TAG.InteropIfd), "Interop IFD").entries;
  const ifd1 = readIfd(first.next, "IFD1").entries;

  let thumbnail = null;
  const tOff = pointer(ifd1, TAG.ThumbOffset);
  const tLen = pointer(ifd1, TAG.ThumbLength);
  if (tOff && tLen) {
    if (tOff + tLen <= b.length) thumbnail = b.slice(tOff, tOff + tLen);
    else warnings.push("The thumbnail points outside the EXIF block");
  }
  return { littleEndian: le, ifd0, exif, gps, interop, ifd1, thumbnail, warnings };
}

/** @param {TiffEntry | undefined} e */
function text(e) {
  return e && typeof e.value === "string" ? e.value.trim() : "";
}
/** @param {TiffEntry | undefined} e */
function nums(e) {
  if (!e) return [];
  return Array.isArray(e.value) ? e.value : e.value instanceof Uint8Array ? Array.from(e.value) : [];
}

/** Windows "XP" tags: UCS-2 little-endian in a BYTE array. @param {TiffEntry | undefined} e */
function ucs2(e) {
  if (!e || !(e.value instanceof Uint8Array)) return "";
  let s = "";
  for (let i = 0; i + 1 < e.value.length; i += 2) {
    const c = e.value[i] | (e.value[i + 1] << 8);
    if (!c) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
}

/** EXIF UserComment: an 8-byte character code, then the text. @param {TiffEntry | undefined} e */
function userComment(e) {
  if (!e || !(e.value instanceof Uint8Array) || e.value.length <= 8) return "";
  const code = latin1(e.value, 0, 8);
  const body = e.value.subarray(8);
  let s;
  if (code.startsWith("UNICODE")) {
    s = "";
    // Byte order isn't stated; guess from where the zero bytes are.
    const le = body.length > 1 && body[1] === 0 && body[0] !== 0;
    for (let i = 0; i + 1 < body.length; i += 2) {
      const c = le ? body[i] | (body[i + 1] << 8) : (body[i] << 8) | body[i + 1];
      if (c) s += String.fromCharCode(c);
    }
  } else {
    s = utf8(body);
  }
  return s.replace(/\0/g, "").trim();
}

export const ORIENTATION = [
  "",
  "Normal",
  "Mirrored",
  "Rotated 180°",
  "Flipped upside down",
  "Mirrored and rotated 90° counter-clockwise",
  "Rotated 90° clockwise",
  "Mirrored and rotated 90° clockwise",
  "Rotated 90° counter-clockwise",
];

/** Tags described one by one below; anything else counts as "other fields". */
const DESCRIBED = new Set([
  TAG.ImageDescription, TAG.Make, TAG.Model, TAG.Orientation, TAG.Software, TAG.DateTime, TAG.Artist,
  TAG.HostComputer, TAG.Copyright, TAG.ExifIfd, TAG.GpsIfd, TAG.InteropIfd, TAG.ExposureTime, TAG.FNumber,
  TAG.Iso, TAG.DateTimeOriginal, TAG.DateTimeDigitized, TAG.OffsetTimeOriginal, TAG.FocalLength,
  TAG.MakerNote, TAG.UserComment, TAG.ImageUniqueId, TAG.OwnerName, TAG.BodySerial, TAG.LensMake,
  TAG.LensModel, TAG.LensSerial, TAG.CameraSerial, TAG.XpTitle, TAG.XpComment, TAG.XpAuthor,
  TAG.XpKeywords, TAG.XpSubject,
]);

/**
 * Plain-language findings for a parsed EXIF block.
 * @param {Tiff} t
 * @param {string} [source]
 * @returns {{ findings: Finding[], orientation: number, thumbnail: Uint8Array | null }}
 */
export function describeTiff(t, source = "EXIF") {
  /** @type {Finding[]} */
  const out = [];
  const { ifd0, exif, gps, ifd1 } = t;
  /** @param {string} key @param {string} label @param {string} value @param {import("./findings.js").Risk} risk */
  const add = (key, label, value, risk) => {
    if (value) out.push(finding(key, label, truncate(value), risk, source));
  };

  // Location.
  if (gps.size) {
    const lat = dms(nums(gps.get(GPS.Lat)));
    const lon = dms(nums(gps.get(GPS.Lon)));
    if (lat !== null && lon !== null) {
      const la = text(gps.get(GPS.LatRef)).toUpperCase() === "S" ? -lat : lat;
      const lo = text(gps.get(GPS.LonRef)).toUpperCase() === "W" ? -lon : lon;
      add("gps", "Location", formatLatLon(la, lo), "high");
    } else {
      add("gps", "GPS data", `${gps.size} GPS field${gps.size === 1 ? "" : "s"}, no coordinates`, "high");
    }
    const alt = nums(gps.get(GPS.Alt))[0];
    if (alt !== undefined && Number.isFinite(alt)) {
      const below = nums(gps.get(GPS.AltRef))[0] === 1;
      add("gps", "Altitude", `${below ? "-" : ""}${alt.toFixed(1)} m`, "high");
    }
    const day = text(gps.get(GPS.DateStamp));
    const hms = nums(gps.get(GPS.TimeStamp));
    if (day || hms.length === 3) {
      const time = hms.length === 3 ? hms.map((n, i) => (i === 2 ? n.toFixed(0) : String(n)).padStart(2, "0")).join(":") : "";
      add("gps-time", "GPS time", `${formatExifDate(day)} ${time} UTC`.trim(), "medium");
    }
    const dir = nums(gps.get(GPS.ImgDirection))[0];
    if (dir !== undefined && Number.isFinite(dir)) add("gps", "Facing direction", `${dir.toFixed(0)}°`, "high");
  }

  // Serial numbers and names.
  add("serial", "Camera serial number", text(exif.get(TAG.BodySerial)) || text(ifd0.get(TAG.CameraSerial)), "high");
  add("serial", "Lens serial number", text(exif.get(TAG.LensSerial)), "high");
  add("owner", "Camera owner", text(exif.get(TAG.OwnerName)), "high");
  add("unique-id", "Unique photo ID", text(exif.get(TAG.ImageUniqueId)), "medium");
  if (exif.has(TAG.MakerNote)) {
    const n = exif.get(TAG.MakerNote)?.count ?? 0;
    add("maker-notes", "Maker notes", `${formatBytes(n)} of private camera-maker data, which often includes a serial number`, "high");
  }

  // Device.
  add("make", "Device make", text(ifd0.get(TAG.Make)), "medium");
  add("model", "Device model", text(ifd0.get(TAG.Model)), "medium");
  const lens = [text(exif.get(TAG.LensMake)), text(exif.get(TAG.LensModel))].filter(Boolean).join(" ");
  add("lens", "Lens", lens, "medium");

  // Dates.
  const offset = text(exif.get(TAG.OffsetTimeOriginal));
  const taken = text(exif.get(TAG.DateTimeOriginal));
  add("date", "Date taken", taken ? `${formatExifDate(taken)}${offset ? ` (UTC${offset})` : ""}` : "", "medium");
  const digitized = text(exif.get(TAG.DateTimeDigitized));
  if (digitized !== taken) add("date", "Date digitized", formatExifDate(digitized), "medium");
  const modified = text(ifd0.get(TAG.DateTime));
  if (modified !== taken) add("date", "Date modified", formatExifDate(modified), "medium");

  // Software and people.
  add("software", "Software", text(ifd0.get(TAG.Software)), "medium");
  add("software", "Computer", text(ifd0.get(TAG.HostComputer)), "medium");
  add("author", "Artist", text(ifd0.get(TAG.Artist)) || ucs2(ifd0.get(TAG.XpAuthor)), "medium");
  add("author", "Copyright", text(ifd0.get(TAG.Copyright)), "medium");
  add("comment", "Description", text(ifd0.get(TAG.ImageDescription)), "medium");
  add("comment", "Comment", userComment(exif.get(TAG.UserComment)) || ucs2(ifd0.get(TAG.XpComment)), "medium");
  add("comment", "Title", ucs2(ifd0.get(TAG.XpTitle)) || ucs2(ifd0.get(TAG.XpSubject)), "medium");
  add("comment", "Keywords", ucs2(ifd0.get(TAG.XpKeywords)), "medium");

  // Camera settings.
  const settings = [];
  const exp = nums(exif.get(TAG.ExposureTime))[0];
  if (exp > 0) settings.push(exp < 1 ? `1/${Math.round(1 / exp)} s` : `${exp} s`);
  const f = nums(exif.get(TAG.FNumber))[0];
  if (f > 0) settings.push(`f/${Number(f.toFixed(1))}`);
  const iso = nums(exif.get(TAG.Iso))[0];
  if (iso > 0) settings.push(`ISO ${iso}`);
  const fl = nums(exif.get(TAG.FocalLength))[0];
  if (fl > 0) settings.push(`${Number(fl.toFixed(1))} mm`);
  add("settings", "Camera settings", settings.join(", "), "low");

  // Thumbnail.
  if (t.thumbnail) {
    const dim = jpegDimensions(t.thumbnail);
    add(
      "thumbnail",
      "Embedded thumbnail",
      `${dim ? `${dim.width} × ${dim.height} px, ` : ""}${formatBytes(t.thumbnail.length)}. A small copy of the photo that can show it before it was cropped or edited`,
      "medium",
    );
  }

  const orientation = nums(ifd0.get(TAG.Orientation))[0] ?? 1;
  if (ifd0.has(TAG.Orientation)) {
    add("orientation", "Rotation flag", `${ORIENTATION[orientation] ?? "Unknown"} (orientation ${orientation})`, "low");
  }

  let other = 0;
  for (const ifd of [ifd0, exif, t.interop, ifd1]) for (const tag of ifd.keys()) if (!DESCRIBED.has(tag)) other++;
  // IFD1 always carries the thumbnail's own layout tags; don't count those twice.
  if (t.thumbnail) other -= [TAG.Compression, TAG.ThumbOffset, TAG.ThumbLength].filter((k) => ifd1.has(k)).length;
  if (other > 0) add("exif-other", "Other EXIF fields", `${other} more technical field${other === 1 ? "" : "s"}`, "low");

  return { findings: out, orientation: orientation >= 1 && orientation <= 8 ? orientation : 1, thumbnail: t.thumbnail };
}

/** Degrees, minutes, seconds to decimal degrees. @param {number[]} v */
function dms(v) {
  if (v.length < 1 || !v.every(Number.isFinite)) return null;
  return (v[0] ?? 0) + (v[1] ?? 0) / 60 + (v[2] ?? 0) / 3600;
}

/**
 * The smallest valid EXIF TIFF structure: IFD0 holding only Orientation.
 * 26 bytes, big-endian.
 * @param {number} orientation 1-8
 */
export function buildOrientationTiff(orientation) {
  const b = new Uint8Array(26);
  b.set([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8]); // "MM", 42, IFD0 at 8
  b.set([0, 1], 8); // one entry
  b.set([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation & 0xff, 0, 0], 10); // Orientation, SHORT, 1, value
  // next IFD offset: 0 (already zero)
  return b;
}
