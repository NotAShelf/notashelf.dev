/// <reference types="vitest" />
import { getViteConfig } from "astro/config";

const root = import.meta.dirname;
export default getViteConfig(
  {
    root,

    test: {
      name: "notashelf.dev",
      environment: "happy-dom",
      globals: true,
      include: ["src/**/*.{test,spec}.{js,ts}"],
      exclude: ["node_modules", "dist"],
      pool: "forks",
      isolate: false,
      setupFiles: ["./src/__tests__/setup.ts"],
      testTimeout: 10000,
      hookTimeout: 10000,
      teardownTimeout: 5000,
    },
  },
  { root },
);
