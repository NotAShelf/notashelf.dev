import type { AstroIntegration } from "astro";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type * as FsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import purgeCss from "../index";

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof FsPromises>();
  return { ...fs, readFile: vi.fn(fs.readFile) };
});

type BuildContext = Parameters<
  NonNullable<AstroIntegration["hooks"]["astro:build:done"]>
>[0];

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function createOutput(files: Record<string, string>) {
  const dir = await mkdtemp(path.join(tmpdir(), "astro-purge-css-"));
  directories.push(dir);
  await Promise.all(
    Object.entries(files).map(([name, contents]) =>
      writeFile(path.join(dir, name), contents),
    ),
  );

  function createLogger(label: string): BuildContext["logger"] {
    return {
      label,
      options: { destination: { write: vi.fn() }, level: "info" },
      fork: createLogger,
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      flush: vi.fn(),
      close: vi.fn(),
    };
  }
  const logger = createLogger("astro-purge-css");
  const context: BuildContext = {
    dir: pathToFileURL(dir + path.sep),
    logger,
    pages: [],
    assets: new Map(),
    collections: {},
  };
  return {
    context,
    logger,
    read: (name: string) => readFile(path.join(dir, name), "utf8"),
    build: (integration = purgeCss({ cssnano: false })) =>
      integration.hooks["astro:build:done"]!(context),
  };
}

it("minifies with CSSNano when enabled by default", async () => {
  const output = await createOutput({
    "index.html": '<div class="used"></div>',
    "site.css": "/*! License notice */ .used { color: red; }",
  });

  await output.build(purgeCss());

  expect(await output.read("site.css")).toBe(".used{color:red}");
});

it("keeps used class and attribute selectors found in HTML and client JavaScript", async () => {
  const html = `
    <div class="from-html blocked" data-level="2" data-count=5
      aria-label="Read more" title="Read &amp; learn"></div>
    <template><span aria-label="Template label"></span></template>
    <script>element.classList.add("from-inline-js");</script>
  `;
  const output = await createOutput({
    "index.html": html,
    "client.js": `
      element.classList.add("from-js");
      element.setAttribute("data-client", "enabled");
    `,
    "site.css": `
      .from-html { color: red }
      .from-js { color: blue }
      .from-inline-js { color: cyan }
      [data-client="enabled"] { display: block }
      .unused { color: green }
      .blocked { color: black }
      .from-html[data-level="2"] { font-weight: bold }
      [data-level="9"] { font-weight: normal }
      [data-count="5"] { padding: 1rem }
      [aria-label="Read more"] { margin: 1rem }
      [aria-label="Template label"] { padding: 1rem }
      [title="Read & learn"] { color: purple }
    `,
  });
  await output.build(purgeCss({ cssnano: false, blocklist: ["blocked"] }));

  const css = await output.read("site.css");
  expect(css).toMatch(/\.from-html\s*\{/);
  expect(css).toMatch(/\.from-js\s*\{/);
  expect(css).toMatch(/\.from-inline-js\s*\{/);
  expect(css).toContain('[data-client="enabled"]');
  expect(css).toContain('.from-html[data-level="2"]');
  expect(css).toContain('[data-count="5"]');
  expect(css).toContain('[aria-label="Read more"]');
  expect(css).toContain('[aria-label="Template label"]');
  expect(css).toContain('[title="Read & learn"]');
  expect(css).not.toContain('[data-level="9"]');
  expect(css).not.toMatch(/\.(?:unused|blocked)\s*\{/);
  expect(await output.read("index.html")).toBe(html);
});

it("extracts each file once in path order and uses the first matching extractor", async () => {
  const sameInput = '<div class="only-in-raw"></div>';
  const output = await createOutput({
    "z.html": "last",
    "b.js": sameInput,
    "a.html": sameInput,
    "a.css": '.from-html[data-state="selected"] { color: red }',
    "b.css": `
      .from-js { color: blue }
      .not-extracted { color: black }
      .only-in-raw { color: red }
    `,
  });
  const extracted: string[] = [];

  await output.build(
    purgeCss({
      cssnano: false,
      purgeCSS: {
        extractors: [
          {
            extensions: [".html"],
            extractor: async (raw) => {
              await Promise.resolve();
              extracted.push(`html:${raw}`);
              return {
                classes: ["from-html"],
                attributes: { names: ["data-state"], values: ["selected"] },
                ids: [],
                tags: [],
                undetermined: [],
              };
            },
          },
          {
            extensions: ["js"],
            extractor: (raw) => {
              extracted.push(`js:${raw}`);
              return ["from-js"];
            },
          },
          { extensions: ["html", "js"], extractor: () => ["not-extracted"] },
        ],
      },
    }),
  );

  expect(extracted).toEqual([
    `html:${sameInput}`,
    `js:${sameInput}`,
    "html:last",
  ]);
  expect(await output.read("a.css")).toContain(
    '.from-html[data-state="selected"]',
  );
  const css = await output.read("b.css");
  expect(css).toContain(".from-js");
  expect(css).not.toMatch(/\.(?:not-extracted|only-in-raw)\b/);
});

it("limits concurrent content file reads", async () => {
  const pageCount = 12;
  const output = await createOutput({
    ...Object.fromEntries(
      Array.from({ length: pageCount }, (_, i) => [
        `page${i}.html`,
        "<div></div>",
      ]),
    ),
    "site.css": "div { color: red }",
  });
  const fs = await vi.importActual<typeof FsPromises>("node:fs/promises");
  const mockedRead = vi.mocked(readFile);
  let active = 0;
  let peak = 0;
  let reads = 0;
  mockedRead.mockImplementation(async (...args) => {
    if (typeof args[0] !== "string" || !args[0].endsWith(".html")) {
      return fs.readFile(...args);
    }
    reads++;
    peak = Math.max(peak, ++active);
    try {
      return await fs.readFile(...args);
    } finally {
      active--;
    }
  });

  try {
    await output.build();
    expect(reads).toBe(pageCount);
    expect(peak).toBeLessThanOrEqual(4);
  } finally {
    mockedRead.mockReset();
  }
});

it("does not carry an unclosed purge ignore annotation into another stylesheet", async () => {
  const output = await createOutput({
    "index.html": '<div class="used"></div>',
    "a.css": "/* purgecss start ignore */ .ignored { color: red }",
    "b.css": ".used { color: blue } .unused { color: red }",
  });

  await output.build();

  expect(await output.read("a.css")).toContain(".ignored");
  const css = await output.read("b.css");
  expect(css).toContain(".used");
  expect(css).not.toContain(".unused");
});

const definitions = `
  :root { --accent: red; --unused-var: black; --runtime-var: green }
  @font-face { font-family: Site; src: url(site.woff2) }
  @font-face { font-family: Unused; src: url(unused.woff2) }
  @keyframes enter { to { opacity: 1 } }
  @keyframes unused-animation { to { opacity: 0 } }
`;
const references =
  ".used { color: var(--accent); font-family: Site; animation: enter 1s }";

it.each(["keyframes", "fontFace", "variables"] as const)(
  "rejects %s pruning across multiple stylesheets before modifying them",
  async (option) => {
    const output = await createOutput({
      "index.html": '<div class="used"></div>',
      "a.css": definitions,
      "b.css": references,
    });
    await expect(
      output.build(purgeCss({ cssnano: false, purgeCSS: { [option]: true } })),
    ).rejects.toThrow(new RegExp(`${option}.*2 stylesheets`));
    expect(await output.read("a.css")).toBe(definitions);
    expect(await output.read("b.css")).toBe(references);
  },
);

it("prunes unused definitions but keeps referenced or safelisted ones", async () => {
  const output = await createOutput({
    "index.html": '<div class="used"></div>',
    "site.css": definitions + references,
  });
  await output.build(
    purgeCss({
      cssnano: false,
      keyframes: true,
      fontFace: true,
      purgeCSS: { variables: true, safelist: { variables: ["--runtime-var"] } },
    }),
  );

  const css = await output.read("site.css");
  expect(css).toContain("--accent: red");
  expect(css).toContain("--runtime-var: green");
  expect(css).toMatch(/@font-face\s*\{\s*font-family:\s*Site\b/);
  expect(css).toContain("@keyframes enter");
  expect(css).not.toMatch(/--unused-var|font-family: Unused|unused-animation/);
});

it("leaves stylesheets unchanged when any page is rendered on demand", async () => {
  const css = ".static-page { color: red } .dynamic-page { color: blue }";
  const output = await createOutput({
    "index.html": '<div class="static-page"></div>',
    "site.css": css,
  });
  const integration = purgeCss();
  const setupBuild = integration.hooks["astro:build:setup"]!;
  await setupBuild({
    logger: output.context.logger,
    target: "server",
    vite: {},
    updateConfig: vi.fn(),
    pages: new Map([
      ["/", { route: { type: "page", route: "/", prerender: true } }],
      [
        "/articles/[slug]",
        {
          route: { type: "page", route: "/articles/[slug]", prerender: false },
        },
      ],
    ]) as Parameters<typeof setupBuild>[0]["pages"],
  });
  await output.build(integration);

  expect(await output.read("site.css")).toBe(css);
  expect(output.logger.warn).toHaveBeenCalledWith(
    expect.stringContaining("/articles/[slug]"),
  );
});

it("does not purge based on client JavaScript alone when no HTML is available", async () => {
  const css = ".server-only { color: blue }";
  const output = await createOutput({
    "client.js": 'element.classList.add("from-js");',
    "site.css": css,
  });
  await output.build();

  expect(await output.read("site.css")).toBe(css);
});

it("includes the content filename and cause when a custom extractor fails", async () => {
  const output = await createOutput({
    "index.html": "<!doctype html>",
    "site.css": ".unused { color: red }",
  });
  const cause = new Error("invalid template");
  const integration = purgeCss({
    purgeCSS: {
      extractors: [
        {
          extensions: ["html"],
          extractor: () => {
            throw cause;
          },
        },
      ],
    },
  });

  await expect(output.build(integration)).rejects.toMatchObject({
    message: expect.stringContaining("index.html"),
    cause,
  });
});

it("fails the build when a generated stylesheet cannot be purged", async () => {
  const output = await createOutput({
    "index.html": "<!doctype html>",
    "invalid.css": ".broken {",
  });
  await expect(output.build()).rejects.toThrow("Failed to process invalid.css");
});
