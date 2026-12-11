import type { AstroIntegration } from "astro";
import {
  compilePathPattern,
  transformBuildOutput,
} from "./src/build-output.ts";
import type {
  AstroEmailObfuscationOptions,
  ObfuscationMethod,
} from "./src/options.js";
import { emailRenderers } from "./src/render-email.ts";
import { createHTMLTransform } from "./src/transform-html.ts";

export type { ObfuscationMethod } from "./src/options.js";

export default function astroEmailObfuscation(
  userOptions: AstroEmailObfuscationOptions = {},
): AstroIntegration {
  const methods: readonly ObfuscationMethod[] = userOptions.methods ?? [
    "rot18",
  ];
  const method = methods.at(-1)!;
  const target = userOptions.target || "both";
  const excludePathPattern = compilePathPattern(userOptions.excludePathPattern);
  if (method === "http-redirect" && !userOptions.redirectBaseUrl) {
    throw new Error(
      "redirectBaseUrl is required when using http-redirect method",
    );
  }
  const transformHTML = createHTMLTransform(userOptions, method, target);

  return {
    name: "astro-email-obfuscation",
    hooks: {
      "astro:config:setup": ({ logger }) => {
        if (!methods.length) {
          throw new Error("At least one obfuscation method is required");
        }
        for (const method of methods) {
          if (!Object.hasOwn(emailRenderers, method)) {
            const supportedMethods = Object.keys(emailRenderers).join(", ");
            logger.error(
              `Invalid obfuscation method: ${method}. Must be one of: ${supportedMethods}`,
            );
            throw new Error(`Invalid obfuscation method: ${method}`);
          }
        }
        if (!["text", "link", "both"].includes(target)) {
          logger.error(
            `Invalid target: ${target}. Must be one of: text, link, both`,
          );
          throw new Error(`Invalid target: ${target}`);
        }
        logger.info(
          `Email obfuscation configured with methods: [${methods.join(", ")}], target: ${target}`,
        );
      },
      "astro:config:done": ({ logger }) => {
        logger.info(
          `Email obfuscation ready for ${process.env.NODE_ENV || "production"} build`,
        );
      },
      "astro:build:done": async ({ dir, logger }) => {
        if (process.env.NODE_ENV === "development" && !userOptions.dev) {
          logger.info("Email obfuscation: Skipping in development mode");
          return;
        }
        logger.info("Email obfuscation: Processing built files...");

        const totalProcessed = await transformBuildOutput(
          dir,
          logger,
          transformHTML,
          excludePathPattern,
        );
        if (totalProcessed > 0) {
          const configuredMethods = methods.join(", ");
          logger.info(
            `Email obfuscation completed: ${totalProcessed} emails processed ` +
              `using methods: [${configuredMethods}]`,
          );
        } else {
          logger.info("Email obfuscation: No emails found to process");
        }
      },
    },
  };
}
