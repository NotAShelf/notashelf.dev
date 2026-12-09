#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { isAbsolute, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const siteDir = "./apps/notashelf.dev";

let stagingDir;
try {
  const { outDir } = parseArgs({
    options: { outDir: { type: "string" } },
  }).values;

  // Astro renames prerendered assets into outDir, which can fail across mounts
  // such as the Nix store. Stage beside the app before copying the result.
  if (outDir && isAbsolute(outDir) && !normalize(outDir).startsWith(rootDir)) {
    stagingDir = mkdtempSync(join(rootDir, siteDir, ".build-out-"));
  }

  const args = ["--filter", siteDir, "--fail-if-no-match", "run", "build"];
  const output = stagingDir ?? outDir;
  if (output !== undefined) args.push("--outDir", output);

  const result = spawnSync("pnpm", args, { cwd: rootDir, stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
  if (stagingDir && result.status === 0) {
    cpSync(stagingDir, outDir, { recursive: true });
  }
} catch (error) {
  console.error("[build]", error);
  process.exitCode = 1;
} finally {
  if (stagingDir) rmSync(stagingDir, { recursive: true, force: true });
}
