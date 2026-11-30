import { describe, it, expect } from "vitest";
import { unified, type MarkdownProcessor } from "@astrojs/markdown-remark";
import { mergeConfig, validateConfig } from "astro/config";
import type { AstroConfig, AstroIntegration } from "astro";
import mathjax, { type AstroMathJaxOptions } from "../../index.ts";

type ConfigSetup = Parameters<
  NonNullable<AstroIntegration["hooks"]["astro:config:setup"]>
>[0];

function markdownConfig(processor?: MarkdownProcessor) {
  return validateConfig(
    { markdown: { processor, syntaxHighlight: false } },
    process.cwd(),
    "build",
  );
}

async function setupMath(config: AstroConfig, options?: AstroMathJaxOptions) {
  let updated = config;
  await mathjax(options).hooks["astro:config:setup"]!({
    config,
    command: "build",
    updateConfig(change) {
      updated = mergeConfig(updated, change);
      return updated;
    },
  } as ConfigSetup);
  return updated;
}

async function renderMarkdown(config: AstroConfig, markdown: string) {
  const renderer = await config.markdown.processor.createRenderer(
    config.markdown,
  );
  return (await renderer.render(markdown)).code;
}

async function renderMath(
  markdown: string,
  options?: AstroMathJaxOptions,
  processor?: MarkdownProcessor,
) {
  return renderMarkdown(
    await setupMath(await markdownConfig(processor), options),
    markdown,
  );
}

describe("astro-mathjax integration", () => {
  it("renders inline and display SVG math with Astro's default processor configuration", async () => {
    const html = await renderMath("Before $x^2$ after.\n\n$$\ny^2\n$$");

    expect(html).toMatch(
      /<p>Before <mjx-container class="MathJax" jax="SVG"><svg\b[\s\S]*?<\/svg><\/mjx-container> after\.<\/p>/,
    );
    expect(html).toMatch(
      /<mjx-container class="MathJax" jax="SVG" display="true"><svg\b[\s\S]*?<\/svg><\/mjx-container>/,
    );
    expect(html).not.toContain("$x^2$");
  });

  it("honors SVG output configuration without losing glyphs", async () => {
    const local = await renderMath("$x$", { svg: { fontCache: "local" } });
    const uncached = await renderMath("$x$", { svg: { fontCache: "none" } });
    const global = await renderMath("$x$", { svg: { fontCache: "global" } });

    expect(local).toContain("<defs>");
    expect(local).toContain("<use ");
    expect(uncached).not.toContain("<defs>");
    expect(uncached).not.toContain("<use ");
    expect(uncached).toContain("<path ");
    expect(global).toMatch(
      /<defs><path id="([^"]+)"[\s\S]*?<\/defs>[\s\S]*?<use [^>]*xlink:href="#\1"/,
    );
  });

  it("preserves Unified's options and runs existing rehype plugins before MathJax", async () => {
    const existing = unified({
      gfm: false,
      remarkPlugins: [
        () => (tree) => {
          const paragraph = tree.children[0];
          if (paragraph?.type === "paragraph") {
            paragraph.children.unshift({
              type: "text",
              value: "From remark: ",
            });
          }
        },
      ],
      rehypePlugins: [
        () => (tree) => {
          const paragraph = tree.children.find(
            (node) => node.type === "element" && node.tagName === "p",
          );
          if (
            paragraph?.type === "element" &&
            paragraph.children.some(
              (node) =>
                node.type === "element" &&
                node.tagName === "code" &&
                Array.isArray(node.properties.className) &&
                node.properties.className.includes("math-inline"),
            )
          ) {
            paragraph.properties["data-existing"] = "before-mathjax";
          }
        },
      ],
    });

    const html = await renderMath("~~literal~~ and $x$", undefined, existing);

    expect(html).toMatch(
      new RegExp(
        '<p data-existing="before-mathjax">From remark: ~~literal~~ and ' +
          /<mjx-container class="MathJax" jax="SVG"><svg\b/.source,
      ),
    );
    expect(html).not.toContain("<del>");
  });

  it("requires explicit Unified configuration when Sätteri features are customized", async () => {
    const config = await markdownConfig();
    Object.assign(config.markdown.processor.options, {
      features: { gfm: false },
    });

    await expect(setupMath(config)).rejects.toThrow(
      /satteri.*markdown\.processor.*unified\(\).*@astrojs\/markdown-remark/,
    );
  });

  it("rejects a Sätteri pipeline extended by an earlier integration", async () => {
    const config = await markdownConfig();
    const { hastPlugins } = config.markdown.processor.options as {
      hastPlugins: unknown[];
    };
    hastPlugins.push({
      name: "render-code-fences",
      element: {
        filter: ["pre"],
        visit: () => ({
          type: "element",
          tagName: "aside",
          properties: {},
          children: [{ type: "text", value: "Custom code block" }],
        }),
      },
    });

    const html = await renderMarkdown(config, "```js\nconst x = 1;\n```");
    expect(html).toContain("<aside>Custom code block</aside>");
    await expect(setupMath(config)).rejects.toThrow(/satteri.*unified\(\)/);
  });

  it("rejects legacy plugins added to the non-Unified pipeline by an earlier hook", async () => {
    const config = mergeConfig(await markdownConfig(), {
      markdown: {
        rehypePlugins: [
          () => (tree) => {
            tree.children.unshift({
              type: "text",
              value: "From legacy rehype",
            });
          },
        ],
      },
    });

    await expect(setupMath(config)).rejects.toThrow(/satteri.*unified\(\)/);
  });

  it("rejects a custom renderer even when it uses the default processor name and options", async () => {
    const defaults = (await markdownConfig()).markdown.processor;
    const config = await markdownConfig({
      ...defaults,
      createRenderer: (shared) =>
        defaults.createRenderer({ ...shared, smartypants: false }),
    });

    await expect(setupMath(config)).rejects.toThrow(/satteri.*unified\(\)/);
  });
});
