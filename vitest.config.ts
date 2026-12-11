import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    projects: ["./apps/*", "./packages/*"],
    coverage: {
      exclude: [
        ".github",
        "nix",
        "scripts", // we don't really want to test those
        // Config files
        "**/*.config.{js, mjs, ts}",
        "**/vitest.workspace.ts",
        "**/coverage/",
        "**/.astro/",
        "**/__tests__/**", // no lets write tests for tests, lol
        // Types etc.
        "**/dist/**",
        "**/types.*.ts",
        "**/*.d.ts",
      ],
    },
  },
});
