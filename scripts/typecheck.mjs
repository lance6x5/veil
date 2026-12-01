/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// Type-check the JSDoc-annotated JavaScript using the TypeScript copy that
// ships inside VS Code (no npm). Optional: the app doesn't need it.
//   node scripts/typecheck.mjs
// Set TYPESCRIPT_PATH to a typescript package folder to use another copy.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { ROOT } from "./serve.mjs";

function findTypeScript() {
  if (process.env.TYPESCRIPT_PATH) return process.env.TYPESCRIPT_PATH;
  const roots = [
    path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Microsoft VS Code"),
    "C:\\Program Files\\Microsoft VS Code",
    "/Applications/Visual Studio Code.app/Contents/Resources/app",
    "/usr/share/code/resources/app",
  ];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    // VS Code keeps versioned subfolders on Windows: <root>/<hash>/resources/app/...
    const candidates = [root, ...fs.readdirSync(root).map((d) => path.join(root, d))];
    for (const c of candidates) {
      for (const rel of ["resources/app/extensions/node_modules/typescript", "extensions/node_modules/typescript"]) {
        const p = path.join(c, rel);
        if (fs.existsSync(path.join(p, "lib", "typescript.js"))) return p;
      }
    }
  }
  return null;
}

const tsPath = findTypeScript();
if (!tsPath) {
  console.error("No TypeScript found. Install VS Code, or set TYPESCRIPT_PATH to a typescript package folder.");
  process.exit(1);
}
const ts = createRequire(import.meta.url)(path.join(tsPath, "lib", "typescript.js"));
const configPath = path.join(ROOT, "jsconfig.json");
const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
const parsed = ts.parseJsonConfigFileContent(config, ts.sys, ROOT, undefined, configPath);
const program = ts.createProgram(parsed.fileNames, parsed.options);
const diagnostics = ts.getPreEmitDiagnostics(program).filter((d) => !d.file || !d.file.fileName.includes("/vendor/"));
const host = { getCanonicalFileName: (f) => f, getCurrentDirectory: () => ROOT, getNewLine: () => "\n" };
console.log(`TypeScript ${ts.version}: ${parsed.fileNames.length} files`);
if (diagnostics.length) {
  console.log(ts.formatDiagnostics(diagnostics, host));
  console.log(`${diagnostics.length} problem(s)`);
  process.exitCode = 1;
} else {
  console.log("No type errors.");
}
