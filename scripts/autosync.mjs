/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// Commit and push everything that has changed, including edits made outside
// Claude Code, so the GitHub repository always matches this folder.
//   node scripts/autosync.mjs          by hand
//   node scripts/autosync.mjs --hook   from the Claude Code hooks in
//                                      .claude/settings.json (session start,
//                                      and the end of every turn)
// After pushing, the package.json version is tagged vX.Y.Z if it isn't yet.
// The commit message lists every file changed, so `git log` reads as a
// commit log. Never commits keys: they're gitignored, and checked again here. Never fails the caller: problems are reported and
// the next run tries again.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NEVER_DIRS = [".cert", ".claude", ".git", "dist", "node_modules", "tests/fixtures/private"];
const SECRET = /\.(pem|key|p12|pfx|crt|csr)$/i;

/** Whether a path must never be committed: keys and tool folders. @param {string} f */
export function neverShared(f) {
  return SECRET.test(f) || NEVER_DIRS.some((d) => f === d || f.startsWith(`${d}/`));
}

const HOOK = process.argv.includes("--hook");

/** @param {string[]} args @param {number} [timeout] */
function git(args, timeout = 30_000) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout }).trim();
}

/** @param {string} text */
function report(text) {
  if (HOOK) console.log(JSON.stringify({ systemMessage: text, suppressOutput: true }));
  else console.log(text);
}

/**
 * A commit subject naming what changed, e.g. "Sync edits: src/app/main.js,
 * README.md" or "Sync edits: 7 files in src/, tests/".
 * @param {{ status: string, file: string }[]} changes
 */
export function subjectFor(changes) {
  const files = changes.map((c) => c.file);
  if (files.length <= 3) return `Sync edits: ${files.join(", ")}`;
  const dirs = [...new Set(files.map((f) => (f.includes("/") ? `${f.split("/")[0]}/` : f)))];
  return `Sync edits: ${files.length} files in ${dirs.slice(0, 4).join(", ")}${dirs.length > 4 ? ", …" : ""}`;
}

/** "M\tsrc/a.js" lines from `git diff --cached --name-status`. @param {string} out */
export function parseNameStatus(out) {
  const words = { A: "added", M: "changed", D: "deleted", R: "renamed", C: "copied", T: "changed" };
  return out.split("\n").filter(Boolean).map((line) => {
    const [code, ...paths] = line.split("\t");
    return { status: words[/** @type {keyof typeof words} */ (code[0])] ?? code, file: paths[paths.length - 1] };
  });
}

function main() {
  try {
    git(["rev-parse", "--git-dir"]);
  } catch {
    return; // not a git checkout (an unzipped package, say)
  }
  const gitDir = path.resolve(ROOT, git(["rev-parse", "--git-dir"]));
  if (["MERGE_HEAD", "rebase-merge", "rebase-apply"].some((f) => fs.existsSync(path.join(gitDir, f)))) {
    return report("GitHub sync skipped: a merge or rebase is in progress. Finish it, then run node scripts/autosync.mjs.");
  }

  let committed = "";
  if (git(["status", "--porcelain"])) {
    git(["add", "-A"]);
    const changes = parseNameStatus(git(["diff", "--cached", "--name-status"]));
    const blocked = changes.filter((c) => neverShared(c.file));
    if (blocked.length) {
      git(["reset", "-q"]);
      return report(`GitHub sync stopped: refusing to commit ${blocked.map((c) => c.file).join(", ")}. Add it to .gitignore or move it.`);
    }
    if (changes.length) {
      const subject = subjectFor(changes);
      const body = changes.map((c) => `- ${c.status}: ${c.file}`).join("\n");
      git(["commit", "-q", "-m", subject, "-m", body, "-m", "Committed by scripts/autosync.mjs."]);
      committed = subject;
    }
  }

  let ahead = 0;
  try {
    ahead = Number(git(["rev-list", "--count", "@{u}..HEAD"]));
  } catch {
    ahead = 1; // no upstream yet: push sets it
  }
  if (!ahead) {
    const tagged = ensureTag();
    const parts = [committed, tagged && `Tagged ${tagged}`].filter(Boolean);
    return parts.length ? report(parts.join(". ")) : undefined;
  }

  try {
    push();
  } catch {
    // Someone pushed from elsewhere (or edited on GitHub): replay our commits on top, once.
    try {
      git(["pull", "--rebase", "--quiet"], 60_000);
      push();
    } catch (err) {
      try {
        git(["rebase", "--abort"]);
      } catch {}
      const why = String(/** @type {any} */ (err).stderr || err).split("\n").find(Boolean) ?? "";
      return report(`${committed ? `${committed}. ` : ""}Not pushed to GitHub yet (${why.trim()}). It will retry next time.`);
    }
  }
  const tagged = ensureTag();
  report(`Synced to GitHub${committed ? `: ${committed}` : ` (${ahead} commit${ahead === 1 ? "" : "s"})`}${tagged ? `, tagged ${tagged}` : ""}`);
}

/** Tag the package.json version (vX.Y.Z) once it's on GitHub; "" if already tagged. */
function ensureTag() {
  try {
    const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const tag = `v${version}`;
    try {
      git(["rev-parse", "-q", "--verify", `refs/tags/${tag}`]);
      return "";
    } catch {}
    git(["tag", "-a", tag, "-m", `Version ${version}`]);
    git(["push", "--quiet", "origin", tag], 60_000);
    return tag;
  } catch {
    return "";
  }
}

function push() {
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  git(["push", "--quiet", "-u", "origin", branch], 60_000);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    report(`GitHub sync failed: ${String(/** @type {any} */ (err).stderr || err).split("\n")[0]}`);
  }
  process.exitCode = 0;
}
