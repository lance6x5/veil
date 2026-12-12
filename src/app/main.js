/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// The page: take files, show what's inside, clean, offer downloads.
// Everything stays in memory; nothing is sent anywhere.
import { formatBytes } from "../core/bytes.js";
import { FORMAT_LABEL, processFile } from "../core/scrub.js";
import { uniqueNames, zipStore } from "../core/zip.js";

/** @typedef {import("../core/scrub.js").Outcome} Outcome */
/** @typedef {import("../core/findings.js").CleanOptions} CleanOptions */
/** @typedef {{ id: number, name: string, size: number, bytes: Uint8Array, outcome: Outcome | null, el: HTMLLIElement, urls: string[] }} Item */

export const VERSION = "0.2.0";

document.getElementById("boot-error")?.remove();

/** @template {HTMLElement} T @param {string} id @returns {T} */
const $ = (id) => /** @type {T} */ (document.getElementById(id));

const pick = /** @type {HTMLInputElement} */ ($("pick"));
const drop = $("drop");
const keepIcc = /** @type {HTMLInputElement} */ ($("keep-icc"));
const keepOrientation = /** @type {HTMLInputElement} */ ($("keep-orientation"));
const status = $("status");
const section = $("results-section");
const list = $("results");
const zipBtn = /** @type {HTMLButtonElement} */ ($("zip"));
const clearBtn = /** @type {HTMLButtonElement} */ ($("clear"));
const template = /** @type {HTMLTemplateElement} */ ($("file-template"));
$("version").textContent = VERSION;

/** @type {Item[]} */
const items = [];
let nextId = 1;
/** @type {string | null} */
let zipUrl = null;

/** @returns {CleanOptions} */
const options = () => ({ keepIcc: keepIcc.checked, keepOrientation: keepOrientation.checked });

pick.addEventListener("change", () => {
  if (pick.files?.length) addFiles([...pick.files]);
  pick.value = "";
});

// Drag and drop anywhere on the page; the drop zone shows it's ready.
for (const type of ["dragenter", "dragover"]) {
  document.addEventListener(type, (e) => {
    const ev = /** @type {DragEvent} */ (e);
    if (!ev.dataTransfer?.types.includes("Files")) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "copy";
    drop.classList.add("over");
  });
}
document.addEventListener("dragleave", (e) => {
  if (!(/** @type {DragEvent} */ (e)).relatedTarget) drop.classList.remove("over");
});
document.addEventListener("drop", (e) => {
  const ev = /** @type {DragEvent} */ (e);
  ev.preventDefault();
  drop.classList.remove("over");
  const files = [...(ev.dataTransfer?.files ?? [])];
  if (files.length) addFiles(files);
});

for (const box of [keepIcc, keepOrientation]) {
  box.addEventListener("change", () => {
    for (const item of items) run(item);
    announce("Options changed. All photos were cleaned again.");
  });
}

clearBtn.addEventListener("click", () => {
  for (const item of items) revoke(item);
  items.length = 0;
  list.replaceChildren();
  dropZip();
  section.hidden = true;
  announce("The list is cleared. Nothing was kept.");
  pick.focus();
});

zipBtn.addEventListener("click", () => {
  const done = items.flatMap((i) => (i.outcome?.kind === "done" ? [{ name: i.outcome.outName, data: i.outcome.result.bytes }] : []));
  if (!done.length) return announce("There are no cleaned photos to download yet.");
  const names = uniqueNames(done.map((d) => d.name));
  const zip = zipStore(done.map((d, k) => ({ name: names[k], data: d.data })));
  dropZip();
  zipUrl = URL.createObjectURL(new Blob([/** @type {BlobPart} */ (zip)], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = zipUrl;
  a.download = "veil-cleaned-photos.zip";
  document.body.append(a);
  a.click();
  a.remove();
  announce(`Zip of ${done.length} cleaned photo${done.length === 1 ? "" : "s"} ready (${formatBytes(zip.length)}).`);
});

function dropZip() {
  if (zipUrl) URL.revokeObjectURL(zipUrl);
  zipUrl = null;
}

/** @param {string} text */
function announce(text) {
  // Clear first so the same text is announced again.
  status.textContent = "";
  requestAnimationFrame(() => (status.textContent = text));
}

/** @param {File[]} files */
async function addFiles(files) {
  section.hidden = false;
  announce(`Checking ${files.length} file${files.length === 1 ? "" : "s"}…`);
  for (const file of files) {
    const el = /** @type {HTMLLIElement} */ (/** @type {DocumentFragment} */ (template.content.cloneNode(true)).firstElementChild);
    /** @type {Item} */
    const item = { id: nextId++, name: file.name || "photo", size: file.size, bytes: new Uint8Array(0), outcome: null, el, urls: [] };
    items.push(item);
    list.append(el);
    const nameEl = /** @type {HTMLElement} */ (el.querySelector(".file-name"));
    nameEl.textContent = item.name;
    nameEl.id = `file-${item.id}`;
    el.querySelector("article")?.setAttribute("aria-labelledby", nameEl.id);
    try {
      item.bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      item.outcome = { kind: "error", label: "File", message: "This file couldn't be read." };
      render(item);
      continue;
    }
    run(item);
    // Let the page breathe between big files.
    await new Promise((r) => setTimeout(r, 0));
  }
  dropZip();
  const done = items.filter((i) => i.outcome?.kind === "done");
  const clean = done.filter((i) => i.outcome?.kind === "done" && i.outcome.check.clean).length;
  const skipped = items.length - done.length;
  announce(
    `${items.length} file${items.length === 1 ? "" : "s"} checked. ${clean} verified clean` +
      (done.length > clean ? `, ${done.length - clean} need a look` : "") +
      (skipped ? `, ${skipped} not supported or unreadable` : "") + ".",
  );
}

/** @param {Item} item */
function run(item) {
  if (!item.bytes.length && item.outcome?.kind === "error") return;
  item.outcome = processFile(item.bytes, item.name, options());
  render(item);
}

/** @param {Item} item */
function revoke(item) {
  for (const u of item.urls) URL.revokeObjectURL(u);
  item.urls = [];
}

/**
 * @param {string} tag @param {string} [cls] @param {string} [text]
 * @returns {HTMLElement}
 */
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** Small line icons, drawn inline (no icon font, no emoji). */
const ICONS = {
  warn: ["M12 3.5 2.5 20h19z", "M12 10v4.5", "M12 17.2v.1"],
  check: ["M5 12.5l4.5 4.5L19 7"],
  cross: ["M6.5 6.5l11 11M17.5 6.5l-11 11"],
  pin: ["M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z", "M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"],
  download: ["M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14"],
};

/** @param {keyof typeof ICONS} name @returns {SVGSVGElement} */
function icon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", `icon icon-${name}`);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/**
 * A verdict line: an icon, then the words (the words carry the meaning).
 * @param {string} cls @param {keyof typeof ICONS} name @param {string} text
 */
function verdict(cls, name, text) {
  const p = h("p", `verdict ${cls}`);
  p.append(icon(name), h("span", "", text));
  return p;
}

/** Same thing found before and after cleaning. @param {import("../core/findings.js").Finding} x */
const sameAs = (x) => `${x.key}|${x.label}|${x.source}`;

/** @param {Item} item */
function render(item) {
  revoke(item);
  dropZip();
  const el = item.el;
  const o = /** @type {Outcome} */ (item.outcome);
  const meta = /** @type {HTMLElement} */ (el.querySelector(".file-meta"));
  const flag = /** @type {HTMLElement} */ (el.querySelector(".flag"));
  const found = /** @type {HTMLElement} */ (el.querySelector(".found"));
  const ul = /** @type {HTMLElement} */ (el.querySelector(".findings"));
  const thumb = /** @type {HTMLElement} */ (el.querySelector(".thumb"));
  const after = /** @type {HTMLElement} */ (el.querySelector(".after"));
  meta.textContent = `${o.kind === "done" ? FORMAT_LABEL[o.format] : o.label} · ${formatBytes(item.size)}`;
  ul.replaceChildren();
  after.replaceChildren();
  thumb.hidden = true;
  flag.hidden = true;

  if (o.kind !== "done") {
    found.hidden = true;
    after.append(verdict("bad", "cross", o.kind === "unsupported" ? "Not supported for cleaning" : "Couldn't clean this file"));
    after.append(h("p", "message", o.kind === "error" ? `It looks damaged: ${o.message}` : o.message));
    return;
  }
  found.hidden = false;

  const f = o.before.findings;
  const risky = f.filter((x) => x.risk === "high");
  if (risky.length) {
    const kinds = new Set(risky.map((x) => (x.key === "gps" || x.key === "place" ? "your location" : x.key === "serial" ? "a serial number" : x.key === "owner" ? "an owner's name" : x.key === "maker-notes" ? "maker notes that may hold a serial number" : "data that can identify you")));
    flag.replaceChildren(icon("warn"), h("span", "", `Contains ${[...kinds].join(", ")}`));
    flag.className = "flag";
    flag.hidden = false;
  } else if (!f.some((x) => x.risk !== "low")) {
    flag.replaceChildren(icon("check"), h("span", "", "No personal details found"));
    flag.className = "flag none";
    flag.hidden = false;
  }

  // Each row says what happened to it in the cleaned copy: removed rows get
  // a redaction bar drawn across the value (CSS), kept rows a "Kept" mark.
  const keptAfter = new Set(o.check.after.findings.map(sameAs));
  const stillThere = new Set(o.check.remaining.map((r) => sameAs(r.finding)));
  if (!f.length) ul.append(h("li", "empty", "No metadata found."));
  let redacted = 0;
  for (const x of f) {
    const state = stillThere.has(sameAs(x)) ? "remains" : keptAfter.has(sameAs(x)) ? "kept" : "removed";
    const li = h("li", `risk-${x.risk} is-${state}${x.key === "gps" ? " is-gps" : ""}`);
    const label = h("span", "f-label");
    if (x.risk === "high") label.append(h("span", "risk-tag", "Risky"));
    label.append(x.label);
    const value = h("span", "f-value", x.value);
    const line = h("span", "f-line");
    if (x.key === "gps") line.append(icon("pin"));
    line.append(value);
    if (state === "removed") {
      // The bar re-types the value on top, so it stays readable.
      value.dataset.redact = x.value;
      value.style.setProperty("--i", String(Math.min(redacted++, 14)));
    }
    const marks = h("span", "f-marks");
    marks.append(h("span", `f-state ${state}`, state === "removed" ? "Removed" : state === "kept" ? "Kept" : "Still there"), h("span", "f-source", x.source));
    li.append(label, line, marks);
    ul.append(li);
  }
  // The "Cleared" stamp lands after the last bar.
  el.style.setProperty("--bars", String(Math.min(redacted, 15)));

  const tb = o.before.thumbnails[0];
  if (tb && tb[0] === 0xff && tb[1] === 0xd8) {
    const url = URL.createObjectURL(new Blob([/** @type {BlobPart} */ (tb)], { type: "image/jpeg" }));
    item.urls.push(url);
    const img = /** @type {HTMLImageElement} */ (thumb.querySelector("img"));
    img.src = url;
    img.alt = `Embedded thumbnail from ${item.name}`;
    thumb.hidden = false;
  }

  const { check, result } = o;
  if (check.clean) {
    const stamp = h("p", "stamp", "Cleared");
    stamp.setAttribute("aria-hidden", "true");
    after.append(stamp, verdict("ok", "check", "Verified clean"));
  } else if (check.problems.length) {
    after.append(verdict("bad", "cross", "The cleaned file didn't pass the check"));
    const pl = h("ul");
    for (const p of check.problems) pl.append(h("li", "", p));
    after.append(pl);
  } else {
    after.append(verdict("warn", "warn", `${check.remaining.length} item${check.remaining.length === 1 ? "" : "s"} remain`));
    const rl = h("ul");
    for (const r of check.remaining) rl.append(h("li", "", `${r.finding.label}: ${r.finding.value}. ${r.why}`));
    after.append(rl);
  }
  const diff = item.size - result.bytes.length;
  after.append(h("p", "sizes mono", `Before ${formatBytes(item.size)} → after ${formatBytes(result.bytes.length)}${diff > 0 ? ` (${formatBytes(diff)} removed)` : ""}`));

  const details = /** @type {HTMLDetailsElement} */ (h("details"));
  details.append(h("summary", "", `What changed (${result.removed.length} removed, ${result.kept.length} kept)`));
  const changes = h("ul");
  for (const r of result.removed) changes.append(h("li", "", `Removed: ${r.label}, ${formatBytes(r.bytes)}`));
  for (const k of result.kept) changes.append(h("li", "", `Kept: ${k}`));
  if (!result.removed.length) changes.append(h("li", "", "Nothing needed removing."));
  details.append(changes);
  after.append(details);

  const url = URL.createObjectURL(new Blob([/** @type {BlobPart} */ (result.bytes)], { type: `image/${o.format}` }));
  item.urls.push(url);
  const a = /** @type {HTMLAnchorElement} */ (h("a", "btn primary"));
  a.append(icon("download"), h("span", "btn-text", `Download ${o.outName}`));
  a.href = url;
  a.download = o.outName;
  after.append(a);
}

// Work offline after the first visit. Skipped on file:// and in tests.
if ("serviceWorker" in navigator && location.protocol !== "file:" && !new URLSearchParams(location.search).has("nosw")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
