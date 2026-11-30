import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import remarkMath from "remark-math";
import rehypeMathjaxSvg from "rehype-mathjax/svg";
import { unified, isUnifiedProcessor } from "@astrojs/markdown-remark";
import type { AstroConfig, AstroIntegration } from "astro";
import { validateConfig } from "astro/config";

export interface MathJaxSvgOptions {
  fontCache?: "local" | "global" | "none";
  scale?: number;
  minScale?: number;
}

export interface AstroMathJaxOptions {
  svg?: MathJaxSvgOptions;
}

async function isDefaultSatteri(
  config: AstroConfig,
  command: string,
): Promise<boolean> {
  const { processor, remarkPlugins, rehypePlugins, remarkRehype } =
    config.markdown;
  if (
    processor.name !== "satteri" ||
    !processor.createMdxRenderer ||
    remarkPlugins?.length ||
    rehypePlugins?.length ||
    Object.keys(remarkRehype ?? {}).length
  ) {
    return false;
  }

  const defaults = (
    await validateConfig({}, fileURLToPath(config.root), command)
  ).markdown.processor;

  // Sätteri's processor name is not a brand. Its factory creates new renderer
  // closures each time, so compare their implementations as well as the options.
  return (
    defaults.name === processor.name &&
    defaults.createMdxRenderer !== undefined &&
    isDeepStrictEqual(defaults.options, processor.options) &&
    Function.prototype.toString.call(defaults.createRenderer) ===
      Function.prototype.toString.call(processor.createRenderer) &&
    Function.prototype.toString.call(defaults.createMdxRenderer) ===
      Function.prototype.toString.call(processor.createMdxRenderer)
  );
}

export default function mathjax(
  options: AstroMathJaxOptions = {},
): AstroIntegration {
  const { svg = {} } = options;
  // Static Markdown output has no document-wide MathJax glyph definitions.
  const svgOptions =
    svg.fontCache === "global" ? { ...svg, fontCache: "local" as const } : svg;

  return {
    name: "astro-mathjax",
    hooks: {
      "astro:config:setup": async ({ config, command, updateConfig }) => {
        const existing = config.markdown?.processor;
        const current =
          existing && isUnifiedProcessor(existing) ? existing : undefined;
        if (
          existing &&
          !current &&
          !(await isDefaultSatteri(config, command))
        ) {
          throw new Error(
            `astro-mathjax cannot use the configured "${existing.name}" Markdown processor. ` +
              "Set `markdown.processor` to `unified()` from `@astrojs/markdown-remark` " +
              "in your Astro config and migrate any processor-specific settings or plugins " +
              "to Unified equivalents.",
          );
        }

        const opts = current?.options;
        updateConfig({
          markdown: {
            processor: unified({
              ...opts,
              remarkPlugins: [...(opts?.remarkPlugins ?? []), remarkMath],
              rehypePlugins: [
                ...(opts?.rehypePlugins ?? []),
                [rehypeMathjaxSvg, { svg: svgOptions }],
              ],
            }),
          },
        });
      },
    },
  };
}
