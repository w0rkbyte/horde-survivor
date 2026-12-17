import { cp } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: {
    copyPublicDir: false,
  },
  plugins: [{
    name: "copy-curated-runtime-assets",
    apply: "build",
    async closeBundle() {
      await cp(
        resolve(process.cwd(), "public", "assets", "runtime"),
        resolve(process.cwd(), "dist", "assets", "runtime"),
        { recursive: true, force: true },
      );
    },
  }],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
