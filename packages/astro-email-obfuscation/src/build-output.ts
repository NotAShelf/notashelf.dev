import type { AstroIntegrationLogger } from "astro";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DECODER_PATH = new URL("../decoder.js", import.meta.url);
const SKIPPED_DIRECTORIES = ["node_modules", ".git", "assets", "_astro"];

export function compilePathPattern(
  pattern: string | RegExp | undefined,
): RegExp | undefined {
  if (pattern === undefined) return;
  try {
    return new RegExp(pattern);
  } catch (cause) {
    throw new Error("Invalid excludePathPattern for email obfuscation", {
      cause,
    });
  }
}

export async function transformBuildOutput(
  dir: URL,
  logger: AstroIntegrationLogger,
  transformHTML: (
    source: string,
    decoderScript: string,
  ) => {
    content: string;
    emailCount: number;
  },
  excludePathPattern: RegExp | undefined,
): Promise<number> {
  const distPath = path.resolve(fileURLToPath(dir));
  const decoderScript = await fs
    .readFile(DECODER_PATH, "utf8")
    .catch((cause) => {
      throw new Error("Email obfuscation: Failed to load decoder script", {
        cause,
      });
    });

  async function processHTMLFile(filePath: string): Promise<number> {
    const relativePath = path.relative(distPath, filePath);
    try {
      if (excludePathPattern) {
        excludePathPattern.lastIndex = 0;
        if (excludePathPattern.test(filePath)) {
          logger.info(
            `Skipping file due to excludePathPattern: ${relativePath}`,
          );
          return 0;
        }
      }
      const source = await fs.readFile(filePath, "utf8");
      const { content, emailCount } = transformHTML(source, decoderScript);
      if (!emailCount) return 0;

      await fs.writeFile(filePath, content);
      logger.info(`Processed ${emailCount} emails in: ${relativePath}`);
      return emailCount;
    } catch (cause) {
      throw new Error(`Email obfuscation: Failed to process ${filePath}`, {
        cause,
      });
    }
  }

  async function processDirectory(dirPath: string): Promise<number> {
    const entries = await fs
      .readdir(dirPath, { withFileTypes: true })
      .catch((cause) => {
        throw new Error(
          `Email obfuscation: Failed to read directory ${dirPath}`,
          {
            cause,
          },
        );
      });
    let total = 0;
    for (const entry of entries) {
      if (entry.isDirectory() && !SKIPPED_DIRECTORIES.includes(entry.name)) {
        total += await processDirectory(path.join(dirPath, entry.name));
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
      total += await processHTMLFile(path.join(dirPath, entry.name));
    }
    return total;
  }

  return processDirectory(distPath);
}
