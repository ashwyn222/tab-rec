// Build a Chrome Web Store-ready zip from the dist/ folder.
//
// Usage:
//   npm run package
//
// Produces ./tabrec-<version>.zip with .map files excluded so the bundle
// stays small. Cross-platform: shells out to `zip` on macOS / Linux and to
// PowerShell's Compress-Archive on Windows.

import { execSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const distDir = resolve(root, "dist");

if (!existsSync(distDir)) {
  console.error("dist/ not found — run `npm run build` first.");
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const manifest = JSON.parse(
  readFileSync(resolve(distDir, "manifest.json"), "utf8"),
);
if (pkg.version !== manifest.version) {
  console.warn(
    `[warn] package.json (${pkg.version}) and manifest.json (${manifest.version}) versions differ.`,
  );
}

const outZip = resolve(root, `tabrec-${manifest.version}.zip`);
if (existsSync(outZip)) rmSync(outZip);

const isWin = process.platform === "win32";
try {
  if (isWin) {
    execSync(
      `powershell -NoProfile -Command "Compress-Archive -Path '${distDir}\\*' -DestinationPath '${outZip}'"`,
      { stdio: "inherit" },
    );
  } else {
    execSync(`cd "${distDir}" && zip -qr "${outZip}" . -x "*.map"`, {
      stdio: "inherit",
      shell: "/bin/bash",
    });
  }
} catch (err) {
  console.error("packaging failed:", err);
  process.exit(1);
}

const sizeKb = Math.round(
  Number(execSync(`wc -c < "${outZip}"`).toString().trim()) / 1024,
);
console.log(`packaged ${outZip} (${sizeKb} kB)`);
