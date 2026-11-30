import type { AstroIntegration } from "astro";
import cssnano from "cssnano";
import type { Options as CSSNanoOptions } from "cssnano";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { glob } from "glob";
import { parse } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";
import postcss from "postcss";
import type { AcceptedPlugin, ProcessOptions } from "postcss";
import {
  ExtractorResultSets,
  PurgeCSS,
  defaultOptions,
  standardizeSafelist,
} from "purgecss";
import type {
  ExtractorResult,
  ExtractorResultDetailed,
  UserDefinedOptions,
} from "purgecss";

interface PostCSSConfig {
  plugins?: AcceptedPlugin[];
  options?: ProcessOptions;
}

type PurgeOptions = Omit<Partial<UserDefinedOptions>, "extractors"> & {
  extractors?: {
    extensions: string[];
    extractor: (content: string) => ExtractorResult | Promise<ExtractorResult>;
  }[];
};

interface PurgeCSSIntegrationOptions {
  purgeCSS?: PurgeOptions;
  cssnano?: boolean | CSSNanoOptions;
  postcss?: PostCSSConfig;
  safelist?: string[];
  blocklist?: string[];
  keyframes?: boolean;
  fontFace?: boolean;
}

const batchSize = 4;

const extractSelectors = (content: string): string[] => {
  const broadMatches: string[] = content.match(/[^<>"'`\s]*[^<>"'`\s:]/g) ?? [];
  const innerMatches = content.match(/[^<>"'`\s.()=]*[^<>"'`\s.():=]/g);
  if (innerMatches === null) {
    return broadMatches;
  }
  return broadMatches.concat(innerMatches);
};

function extractHTMLSelectors(content: string): ExtractorResultDetailed {
  const names: string[] = [];
  const values: string[] = [];
  const nodes: DefaultTreeAdapterTypes.Node[] = [
    parse(content, { scriptingEnabled: false }),
  ];
  while (nodes.length > 0) {
    const node = nodes.pop()!;
    if ("attrs" in node) {
      for (const { name, value } of node.attrs) {
        names.push(name);
        values.push(value);
      }
    }
    if ("childNodes" in node) {
      for (const child of node.childNodes) nodes.push(child);
    }
    if ("content" in node) nodes.push(node.content);
  }

  return {
    attributes: { names, values },
    classes: [],
    ids: [],
    tags: [],
    undetermined: extractSelectors(content),
  };
}

function purgeCSSIntegration(
  options: PurgeCSSIntegrationOptions = {},
): AstroIntegration {
  const {
    cssnano: cssnanoOptions,
    postcss: postcssConfig,
    purgeCSS: { extractors, ...purgeOptions } = {},
    safelist,
    blocklist,
    keyframes,
    fontFace,
  } = options;

  const finalPurgeOptions = {
    ...defaultOptions,
    ...purgeOptions,
    safelist: standardizeSafelist(safelist ?? purgeOptions.safelist),
    ...(blocklist && { blocklist }),
    ...(keyframes !== undefined && { keyframes }),
    ...(fontFace !== undefined && { fontFace }),
  };
  let onDemandRoute: string | undefined;

  return {
    name: "astro-purgecss",
    hooks: {
      "astro:build:setup": ({ pages }) => {
        onDemandRoute = undefined;
        // Use the actual build routes; content sync also resolves dev-only routes.
        for (const { route } of pages.values()) {
          if (
            !route.prerender &&
            (route.type === "page" ||
              (route.type === "endpoint" && route.origin !== "internal"))
          ) {
            onDemandRoute = route.route;
            break;
          }
        }
      },
      "astro:build:done": async ({ dir, logger }) => {
        const route = onDemandRoute;
        onDemandRoute = undefined;
        if (route !== undefined) {
          logger.warn(`Skipping CSS purging: ${route} is rendered on demand`);
          return;
        }

        const distPath = fileURLToPath(dir);
        const files = (
          await glob("**/*.{css,html,js}", {
            cwd: distPath,
            dot: true,
            nodir: true,
          })
        ).sort();
        const cssFiles = files.filter((file) => file.endsWith(".css"));

        if (cssFiles.length === 0) {
          logger.info("No CSS files found to purge");
          return;
        }

        const contentFiles = files.filter((file) => !file.endsWith(".css"));
        if (!contentFiles.some((file) => file.endsWith(".html"))) {
          logger.warn("Skipping CSS purging: no generated HTML found");
          return;
        }

        const declarationOptions = (
          ["keyframes", "fontFace", "variables"] as const
        ).filter((option) => finalPurgeOptions[option]);
        if (cssFiles.length > 1 && declarationOptions.length > 0) {
          throw new Error(
            `Cannot purge ${declarationOptions.join(", ")} ` +
              `across ${cssFiles.length} stylesheets: ` +
              "definitions can be referenced from other files",
          );
        }

        logger.info(`Found ${cssFiles.length} CSS files to purge`);

        const getExtractor = (extension: string) =>
          extractors?.find(({ extensions }) =>
            extensions.some((suffix) => suffix && extension.endsWith(suffix)),
          )?.extractor;
        const extractHTML = getExtractor(".html") ?? extractHTMLSelectors;
        const extractJS = getExtractor(".js") ?? extractSelectors;
        const selectors = new ExtractorResultSets([]);

        for (let i = 0; i < contentFiles.length; i += batchSize) {
          const batch = contentFiles.slice(i, i + batchSize);
          const contents = await Promise.all(
            batch.map(async (file) => {
              try {
                return await readFile(path.join(distPath, file), "utf8");
              } catch (error) {
                throw new Error(`Failed to read ${file}`, { cause: error });
              }
            }),
          );

          for (const [index, file] of batch.entries()) {
            try {
              const extractor = file.endsWith(".html")
                ? extractHTML
                : extractJS;
              selectors.merge(await extractor(contents[index]));
            } catch (error) {
              throw new Error(`Failed to extract selectors from ${file}`, {
                cause: error,
              });
            }
          }
        }

        const plugins: AcceptedPlugin[] = [...(postcssConfig?.plugins ?? [])];
        if (cssnanoOptions !== false) {
          const config =
            typeof cssnanoOptions === "object" ? cssnanoOptions : {};
          plugins.push(
            cssnano({
              ...config,
              preset: config.preset ?? [
                "default",
                {
                  discardComments: { removeAll: true },
                  discardOverridden: false,
                  reduceIdents: false,
                  zindex: false,
                },
              ],
            }),
          );
        }
        const processor = plugins.length > 0 ? postcss(plugins) : undefined;

        const processCSSFile = async (cssFile: string) => {
          const cssPath = path.join(distPath, cssFile);
          try {
            const originalCSS = await readFile(cssPath, "utf8");
            const purge = new PurgeCSS();
            purge.options = finalPurgeOptions;
            if (finalPurgeOptions.variables) {
              purge.variablesStructure.safelist =
                finalPurgeOptions.safelist.variables;
            }
            const [result] = await purge.getPurgedCSS(
              [{ raw: originalCSS }],
              selectors,
            );

            const finalCSS = processor
              ? (
                  await processor.process(result.css, {
                    from: undefined,
                    ...postcssConfig?.options,
                  })
                ).css
              : result.css;
            await writeFile(cssPath, finalCSS);

            const reduction = originalCSS.length
              ? (
                  ((originalCSS.length - finalCSS.length) /
                    originalCSS.length) *
                  100
                ).toFixed(1)
              : "0.0";
            return `${cssFile} - ${originalCSS.length}b → ${finalCSS.length}b (${reduction}% reduction)`;
          } catch (error) {
            throw new Error(`Failed to process ${cssFile}`, { cause: error });
          }
        };

        for (let i = 0; i < cssFiles.length; i += batchSize) {
          const results = await Promise.all(
            cssFiles.slice(i, i + batchSize).map(processCSSFile),
          );
          for (const result of results) logger.info(result);
        }

        logger.info("CSS purging completed");
      },
    },
  };
}

export default purgeCSSIntegration;
export { purgeCSSIntegration };
export type { PurgeCSSIntegrationOptions, CSSNanoOptions, PostCSSConfig };
