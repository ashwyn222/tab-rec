import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = __dirname;

/**
 * TabRec Vite config.
 *
 * Builds three entry points:
 *   - popup.html (React UI)
 *   - offscreen.html (MediaRecorder host)
 *   - mic-permission.html (one-time microphone prompt)
 *   - service-worker.js (background)
 *
 * Then copies the static manifest + generated icons into dist/.
 */
export default defineConfig({
  root,
  // Emit relative asset paths so the popup/offscreen HTML works when loaded
  // from `chrome-extension://<id>/popup.html`.
  base: "./",
  plugins: [
    react(),
    {
      name: "tabrec-static",
      apply: "build",
      closeBundle() {
        const distDir = resolve(root, "dist");
        if (!existsSync(distDir)) mkdirSync(distDir, { recursive: true });

        // Copy manifest, bumping any source paths Vite already rewrote.
        const manifestSrc = resolve(root, "src/manifest.json");
        const manifestDest = resolve(distDir, "manifest.json");
        const manifest = JSON.parse(readFileSync(manifestSrc, "utf8"));
        writeFileSync(manifestDest, JSON.stringify(manifest, null, 2));

        // Copy icons.
        const iconsSrc = resolve(root, "public/icons");
        if (existsSync(iconsSrc)) {
          const iconsDest = resolve(distDir, "icons");
          mkdirSync(iconsDest, { recursive: true });
          cpSync(iconsSrc, iconsDest, { recursive: true });
        }
      },
    },
  ],
  build: {
    target: "esnext",
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        popup: resolve(root, "popup.html"),
        offscreen: resolve(root, "offscreen.html"),
        "mic-permission": resolve(root, "mic-permission.html"),
        "service-worker": resolve(root, "src/background/service-worker.ts"),
      },
      output: {
        // Stable filenames so manifest.json keeps working.
        entryFileNames: (chunk) => {
          if (chunk.name === "service-worker") return "service-worker.js";
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});

// Suppress unused import warning for esbuild copy helper used elsewhere.
void copyFileSync;
