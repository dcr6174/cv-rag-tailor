import { defineConfig } from "vitest/config";

// The app is served from https://dcr6174.github.io/cv-rag-tailor/, so every
// asset URL needs the repository name as its base path.
export default defineConfig({
  base: "/cv-rag-tailor/",
  server: {
    fs: { allow: [".."] },
  },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
