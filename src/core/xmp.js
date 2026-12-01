/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// XMP (Adobe's XML metadata): find the properties people care about.
// A pattern match over the XML text, not a full RDF parser: enough to tell
// people what's there, since every XMP block is removed anyway.
import { formatBytes } from "./bytes.js";
import { finding, formatExifDate, formatLatLon, truncate } from "./findings.js";

/** @typedef {import("./findings.js").Finding} Finding */

/** @param {string} s */
function unescapeXml(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * The value of an XMP property, written as an attribute or an element
 * (lists joined with commas), or "".
 * @param {string} xml @param {string} prop e.g. "tiff:Make"
 */
export function xmpValue(xml, prop) {
  const attr = new RegExp(`\\s${prop}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(xml);
  if (attr) return unescapeXml(attr[2] ?? attr[3] ?? "").trim();
  const el = new RegExp(`<${prop}(?:\\s[^>]*)?>([\\s\\S]*?)</${prop}>`).exec(xml);
  if (!el) return "";
  const inner = el[1];
  const items = [...inner.matchAll(/<rdf:li(?:\s[^>]*)?>([\s\S]*?)<\/rdf:li>/g)].map((m) => m[1]);
  const parts = items.length ? items : [inner];
  return parts.map((p) => unescapeXml(p.replace(/<[^>]*>/g, "")).trim()).filter(Boolean).join(", ");
}

/** @param {string} xml @param {string} prop */
function hasProp(xml, prop) {
  return new RegExp(`(\\s${prop}\\s*=|<${prop}[\\s>/])`).test(xml);
}

/** XMP GPS coordinate "41,52.8N" or "41,52,48N" to decimal degrees. @param {string} s */
export function parseXmpCoordinate(s) {
  const m = /^\s*(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?\s*([NSEW])\s*$/i.exec(s);
  if (!m) return null;
  const v = Number(m[1]) + Number(m[2]) / 60 + Number(m[3] ?? 0) / 3600;
  return /[SW]/i.test(m[4]) ? -v : v;
}

/**
 * @param {string} xml the XMP packet
 * @param {string} [source]
 * @returns {Finding[]}
 */
export function describeXmp(xml, source = "XMP") {
  /** @type {Finding[]} */
  const out = [];
  /** @param {string} key @param {string} label @param {string} value @param {import("./findings.js").Risk} risk */
  const add = (key, label, value, risk) => {
    if (value) out.push(finding(key, label, truncate(value), risk, source));
  };
  const props = new Set(
    [...xml.matchAll(/(?:\s|<)([A-Za-z][\w-]*:[A-Za-z][\w-]*)(?=\s*=|[\s>/])/g)]
      .map((m) => m[1])
      .filter((p) => !/^(rdf|x|xml|xmlns|stEvt|stRef):/.test(p)),
  );
  add("xmp", "XMP metadata", `${formatBytes(new TextEncoder().encode(xml).length)}, ${props.size} kind${props.size === 1 ? "" : "s"} of property`, "medium");

  const lat = parseXmpCoordinate(xmpValue(xml, "exif:GPSLatitude"));
  const lon = parseXmpCoordinate(xmpValue(xml, "exif:GPSLongitude"));
  if (lat !== null && lon !== null) add("gps", "Location", formatLatLon(lat, lon), "high");
  else if (/exif:GPS/.test(xml)) add("gps", "GPS data", "GPS fields without readable coordinates", "high");
  const place = ["Iptc4xmpCore:Location", "photoshop:City", "photoshop:State", "photoshop:Country"]
    .map((p) => xmpValue(xml, p)).filter(Boolean).join(", ");
  add("place", "Place", place, "high");

  add("serial", "Camera serial number", xmpValue(xml, "exifEX:BodySerialNumber") || xmpValue(xml, "aux:SerialNumber"), "high");
  add("serial", "Lens serial number", xmpValue(xml, "exifEX:LensSerialNumber") || xmpValue(xml, "aux:LensSerialNumber"), "high");
  add("owner", "Camera owner", xmpValue(xml, "exifEX:CameraOwnerName") || xmpValue(xml, "aux:OwnerName"), "high");
  add("make", "Device make", xmpValue(xml, "tiff:Make"), "medium");
  add("model", "Device model", xmpValue(xml, "tiff:Model"), "medium");
  add("lens", "Lens", xmpValue(xml, "exifEX:LensModel") || xmpValue(xml, "aux:Lens"), "medium");
  const date = xmpValue(xml, "exif:DateTimeOriginal") || xmpValue(xml, "photoshop:DateCreated") || xmpValue(xml, "xmp:CreateDate");
  add("date", "Date taken", formatExifDate(date.replace("T", " ")), "medium");
  add("software", "Software", xmpValue(xml, "xmp:CreatorTool"), "medium");
  add("author", "Creator", xmpValue(xml, "dc:creator"), "medium");
  add("author", "Rights", xmpValue(xml, "dc:rights"), "medium");
  add("comment", "Description", xmpValue(xml, "dc:description") || xmpValue(xml, "dc:title"), "medium");
  add("comment", "Keywords", xmpValue(xml, "dc:subject"), "medium");
  if (hasProp(xml, "xmpMM:History")) add("history", "Editing history", "A record of the edits made to this photo", "medium");
  const ids = ["xmpMM:DocumentID", "xmpMM:OriginalDocumentID", "xmpMM:InstanceID"].filter((p) => hasProp(xml, p));
  if (ids.length) add("unique-id", "Document IDs", `${ids.length} ID${ids.length === 1 ? "" : "s"} that can link copies of this photo`, "medium");
  if (hasProp(xml, "GDepth:Data") || hasProp(xml, "GImage:Data")) {
    add("hidden-image", "Hidden extra image", "A depth map or the original before edits, stored as text", "medium");
  }
  if (hasProp(xml, "GCamera:MotionPhoto") || hasProp(xml, "GCamera:MicroVideo")) {
    add("hidden-image", "Motion photo", "Marks a short video stored with the photo", "medium");
  }
  return out;
}
