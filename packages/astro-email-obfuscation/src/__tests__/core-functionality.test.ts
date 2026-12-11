import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import astroEmailObfuscation from "../../index.js";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((dir) => rm(dir, { recursive: true, force: true })),
  );
  vi.useRealTimers();
});

async function outputDirectory() {
  const dir = await mkdtemp(path.join(tmpdir(), "astro-email-obfuscation-"));
  directories.push(dir);
  return dir;
}

async function processOutput(
  dir: string,
  options: Parameters<typeof astroEmailObfuscation>[0] = {},
) {
  const integration = astroEmailObfuscation({ ...options, dev: true });
  const context = {
    dir: pathToFileURL(dir + path.sep),
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  } as unknown as Parameters<
    NonNullable<(typeof integration.hooks)["astro:build:done"]>
  >[0];
  await integration.hooks["astro:build:done"]!(context);
}

async function build(
  html: string,
  options: Parameters<typeof astroEmailObfuscation>[0] = {},
  filename = "index.html",
) {
  const dir = await outputDirectory();
  const file = path.join(dir, filename);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, html);
  await processOutput(dir, options);
  return readFile(file, "utf8");
}

function rendered(html: string) {
  const dom = new JSDOM(html, {
    runScripts: "dangerously",
    url: "https://example.com",
  });
  dom.window.document.dispatchEvent(new dom.window.Event("DOMContentLoaded"));
  return dom;
}

describe("built email pages", () => {
  it("obfuscates eligible siblings even when another element is excluded or already obfuscated", async () => {
    const html = `<body><div class="no-obfuscate"><a href="mailto:leave@example.com">Leave</a> leave@example.com</div><p>first@example.com</p><span class="rot18-email" data-email="byq@rknzcyr.pbz">old@example.com</span><p>second@example.com</p><script>const email = "script@example.com"</script></body>`;
    const result = await build(html);
    const dom = rendered(result);
    const document = dom.window.document;
    expect(document.querySelector(".no-obfuscate")?.textContent).toContain(
      "leave@example.com",
    );
    expect(
      document.querySelector(".no-obfuscate a")?.getAttribute("href"),
    ).toBe("mailto:leave@example.com");
    expect(
      document.querySelector('span.rot18-email[data-email="byq@rknzcyr.pbz"]')
        ?.textContent,
    ).toBe("old@example.com");
    expect(document.querySelectorAll("p .rot18-email")).toHaveLength(2);
    expect(document.querySelector("script")?.textContent).toContain(
      '"script@example.com"',
    );
    dom.window.close();
  });

  it("does not mistake raw text or quoted attribute values for markup", async () => {
    const untouched = `<A  data-note='href="mailto:fake@example.com" >'
      HREF='/ordinary'>ordinary&#64;example.com</A>`;
    const script = `<script>if (1 < 2) { window.rawText = "script@example.com </body>"; }</script>`;
    const result = await build(`<!doctype html><html><head>
      <title>title@example.com &lt;p&gt;</title>
      ${script}
    </head><body>
      <textarea><p>textarea@example.com</p></textarea>
      <xmp><p>xmp@example.com</p></xmp>
      <div data-note='class="no-obfuscate" >'>description@example.com</div>
      ${untouched}
      <p class="no&#45;obfuscate">keep@example.com</p>
    </body></html>`);
    expect(result).toContain(untouched);
    expect(result).toContain(script);
    const dom = rendered(result);
    const { document } = dom.window;
    expect(document.title).toBe("title@example.com <p>");
    expect(Reflect.get(dom.window, "rawText")).toBe(
      "script@example.com </body>",
    );
    expect(document.querySelector("textarea")?.value).toBe(
      "<p>textarea@example.com</p>",
    );
    expect(document.querySelector("xmp")?.textContent).toBe(
      "<p>xmp@example.com</p>",
    );
    expect(document.querySelector("div > .rot18-email")).not.toBeNull();
    expect(
      document.querySelector("div > .email-obfuscation-interactive"),
    ).not.toBeNull();
    expect(document.querySelector('a[href="/ordinary"]')?.textContent).toBe(
      "ordinary@example.com",
    );
    expect(document.querySelector(".no-obfuscate")?.textContent).toBe(
      "keep@example.com",
    );
    dom.window.close();
  });

  it("only replaces standalone text in text mode, even when the method emits a link", async () => {
    const result = await build(
      `<body>
      <a href="/directory">directory@example.com</a>
      <a href="mailto:office@example.com">office@example.com</a>
      <button><em>action@example.com</em></button>
      <p>plain@example.com</p>
    </body>`,
      {
        target: "text",
        methods: ["http-redirect"],
        redirectBaseUrl: "/contact",
      },
    );
    const dom = rendered(result);
    const { document } = dom.window;
    expect(document.querySelector('a[href="/directory"]')?.textContent).toBe(
      "directory@example.com",
    );
    expect(
      document.querySelector('a[href="mailto:office@example.com"]')
        ?.textContent,
    ).toBe("office@example.com");
    expect(document.querySelector("button em")?.textContent).toBe(
      "action@example.com",
    );
    expect(document.querySelector("p > a.http-redirect-email")).not.toBeNull();
    dom.window.close();
  });

  it("accepts valid address characters and keywords while excluding host and unit names", async () => {
    const result = await build(`<body>
      <p>
        description&#64;example.com and +support@monitor.com;
        bad..dot@example.com;
        root@host.local; backup@disk.service
      </p>
      <a href="mailto:o%27hara@example.com"><strong>Contact o&#39;hara@example.com</strong></a>
      <a href="mailto:bad%ZZ@example.com">Malformed address</a>
    </body>`);
    const dom = rendered(result);
    const { document } = dom.window;
    expect(
      document.querySelector('a[href="mailto:bad%ZZ@example.com"]')
        ?.textContent,
    ).toBe("Malformed address");
    expect(document.querySelectorAll("p .rot18-email")).toHaveLength(2);
    expect(document.querySelector("p")?.textContent).toContain(
      "bad..dot@example.com",
    );
    expect(document.querySelector("p")?.textContent).toContain(
      "root@host.local; backup@disk.service",
    );
    expect(result).not.toContain("o'hara@example.com");
    const control = document.querySelector<HTMLElement>("body > .rot18-email")!;
    vi.useFakeTimers();
    control.click();
    const alias = document.querySelectorAll<HTMLElement>("p .rot18-email")[1];
    alias.click();
    vi.advanceTimersByTime(150);
    expect(control.querySelector("a")?.getAttribute("href")).toBe(
      "mailto:o'hara@example.com",
    );
    expect(control.querySelector("a strong")?.textContent).toBe(
      "Contact o'hara@example.com",
    );
    expect(alias.querySelector("a")?.getAttribute("href")).toBe(
      "mailto:+support@monitor.com",
    );
    dom.window.close();
  });

  it("spells out the address for readers without JavaScript", async () => {
    const source = '<a href="mailto:first.last@example.com">Contact</a>';
    const spelledOut =
      "<noscript><span>first [dot] last [at] example [dot] com</span></noscript>";

    const result = await build(source);
    expect(result).toContain(spelledOut);
    expect(result).not.toContain("first.last@example.com");
    expect(await build(source, { includeFallbacks: false })).not.toContain(
      "<noscript>",
    );
  });

  it("keeps enclosing apostrophes outside the revealed email link", async () => {
    const result = await build(
      "<p>Contact 'user@example.com' or 'o&#39;hara@example.com'.</p>",
      { includeFallbacks: false },
    );
    const dom = rendered(result);
    try {
      vi.useFakeTimers();
      const paragraph = dom.window.document.querySelector("p")!;
      const controls = paragraph.querySelectorAll<HTMLElement>(".rot18-email");
      for (const control of controls) control.click();
      vi.advanceTimersByTime(150);

      const links = [...paragraph.querySelectorAll("a")];
      expect(links.map((link) => link.getAttribute("href"))).toEqual([
        "mailto:user@example.com",
        "mailto:o'hara@example.com",
      ]);
      expect(paragraph.textContent).toContain(
        "Contact 'user@example.com' or 'o'hara@example.com'.",
      );
    } finally {
      dom.window.close();
    }
  });

  it("hides addresses split across formatting nodes while preserving the label", async () => {
    const result = await build(`
      <a href="mailto:user@example.com">
        <b>Contact</b> <strong>User</strong><!-- split -->@example<span>.com</span>
      </a>
    `);
    const dom = rendered(result);
    try {
      vi.useFakeTimers();
      const control =
        dom.window.document.querySelector<HTMLElement>(".rot18-email")!;
      expect(control.textContent?.toLowerCase()).not.toContain(
        "user@example.com",
      );
      expect(control.querySelector("b")?.textContent).toBe("Contact");
      control.click();
      vi.advanceTimersByTime(150);
      const link = control.querySelector("a");
      expect(link?.getAttribute("href")).toBe("mailto:user@example.com");
      expect(link?.textContent?.trim()).toBe("Contact user@example.com");
      expect(link?.querySelector("b")?.textContent).toBe("Contact");
    } finally {
      dom.window.close();
    }
  });

  it("preserves SVG label references without exposing the recipient in SVG metadata", async () => {
    const email = "team@example.com";
    const result = await build(
      `<a href="mailto:${email}" aria-labelledby="envelope-title" aria-describedby="envelope-desc">
        <svg role="img">
          <title id="envelope-title">Contact the team</title>
          <desc id="envelope-desc">Send a message to ${email}</desc>
          <style>.envelope { fill: currentColor; }</style>
          <path class="envelope" d="M0 0"/>
        </svg>
      </a>`,
      { methods: ["masked"] },
    );
    expect(result).not.toContain(email);
    const dom = rendered(result);
    try {
      const { document } = dom.window;
      const control = document.querySelector<HTMLElement>(".masked-email");
      if (!control) throw new Error("Missing masked reveal control");
      expect(control.querySelector("svg style")?.textContent).toContain(
        "fill: currentColor",
      );
      vi.useFakeTimers();
      control.click();
      vi.advanceTimersByTime(150);
      const link = control.querySelector("a");
      expect(link?.getAttribute("href")).toBe(`mailto:${email}`);
      expect(link?.getAttribute("aria-labelledby")).toBe("envelope-title");
      expect(link?.getAttribute("aria-describedby")).toBe("envelope-desc");
      expect(link?.querySelector("svg title")?.textContent).toBe(
        "Contact the team",
      );
      expect(link?.querySelector("svg desc")?.textContent).toBe(
        "Send a message to email address",
      );
    } finally {
      dom.window.close();
    }
  });

  it("keeps the recipient out of raw HTML and the idle DOM before keyboard reveal", async () => {
    const email = "team@example.com";
    const encoded = "team%40example.com";
    const result =
      await build(`<a id="contact" href="&#9;mailto:${encoded}&#10;"
      aria-label="Send email to ${email}" title="${encoded}">
      <strong data-contact="${encoded}">Email the team</strong>
      <!-- ${email} --><template>${email}</template><script type="application/json">"${email}"</script>
    </a>`);
    expect(result).not.toContain(email);
    expect(result).not.toContain(encoded);

    const dom = rendered(result);
    try {
      const { document } = dom.window;
      const control = document.querySelector<HTMLElement>("#contact");
      if (!control) throw new Error("Missing contact reveal control");
      expect(document.documentElement.outerHTML).not.toContain(email);
      expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
      expect(control.querySelector("strong")?.textContent).toBe(
        "Email the team",
      );

      vi.useFakeTimers();
      control.focus();
      control.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
        }),
      );
      vi.advanceTimersByTime(150);
      const link = control.querySelector("a");
      expect(link?.getAttribute("href")).toBe(`mailto:${email}`);
      expect(document.activeElement).toBe(link);
    } finally {
      dom.window.close();
    }
  });

  it("masks each occurrence independently and reveals only on activation", async () => {
    const email = "team+web42@example.com";
    const result = await build(
      `<p>${email}</p><a href="mailto:${email}"><strong>Email the team</strong></a>`,
      { methods: ["masked"] },
    );
    expect(result).not.toMatch(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);
    expect(result).not.toContain(Buffer.from(email).toString("base64"));
    const dom = rendered(result);
    try {
      const { document, KeyboardEvent } = dom.window;
      const controls = document.querySelectorAll<HTMLElement>(".masked-email");
      expect(controls).toHaveLength(2);
      const [text, label] = controls;
      expect(document.documentElement.outerHTML).not.toContain(email);
      expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
      const payloads = Array.from(controls, (control) => {
        const payload = control.getAttribute("data-email-mask");
        if (!payload) throw new Error("Missing masked email payload");
        expect(dom.window.atob(payload)).not.toContain(email);
        return payload;
      });
      expect(new Set(payloads).size).toBe(2);

      vi.useFakeTimers();
      label.click();
      text.focus();
      text.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      vi.advanceTimersByTime(150);
      const textLink = text.querySelector("a");
      const labelLink = label.querySelector("a");
      expect(textLink?.getAttribute("href")).toBe(`mailto:${email}`);
      expect(labelLink?.getAttribute("href")).toBe(`mailto:${email}`);
      expect(labelLink?.querySelector("strong")?.textContent).toBe(
        "Email the team",
      );
      expect(document.activeElement).toBe(textLink);
      expect(document.querySelector("[data-email-mask]")).toBeNull();
    } finally {
      dom.window.close();
    }
  });

  it("recognizes the decoder as an actual script and preserves legacy Base64 reveals", async () => {
    const marker =
      "Email Obfuscation Decoder - Client-side JavaScript for Astro Email";
    const legacy = Buffer.from("legacy@example.com").toString("base64");
    const result = await build(`<body>
      <p>${marker}</p>
      <script>const marker = ${JSON.stringify(marker)};</script>
      <script type="application/json" data-astro-email-obfuscation-decoder>{}</script>
      <template><script data-astro-email-obfuscation-decoder>const inactive = true;</script></template>
      <span id="legacy" data-obfuscated-email="${legacy}">Reveal old address</span>
      <p>new@example.com</p>
    </body>`);
    const rebuilt = await build(
      result.replace("</body>", "<p>again@example.com</p></body>"),
    );
    const dom = rendered(rebuilt);
    const { document } = dom.window;
    expect(
      document.querySelectorAll(
        "script[data-astro-email-obfuscation-decoder]:not([type])",
      ),
    ).toHaveLength(1);
    const control = document.querySelector<HTMLElement>("#legacy")!;
    vi.useFakeTimers();
    control.click();
    vi.advanceTimersByTime(150);
    expect(control.querySelector("a")?.getAttribute("href")).toBe(
      "mailto:legacy@example.com",
    );
    expect(document.querySelectorAll("p .rot18-email")).toHaveLength(2);
    dom.window.close();
  });

  it("upgrades the script emitted by previous versions instead of registering two decoders", async () => {
    const result = await build(`<body>
      <script id="old-decoder">/**
       * Email Obfuscation Decoder - Client-side JavaScript for Astro Email
       * Obfuscation integration.
       */
      window.oldDecoderRan = true;
      </script>
      <p>team@example.com</p>
    </body>`);
    const dom = rendered(result);
    const { document } = dom.window;
    expect(document.querySelectorAll("script")).toHaveLength(1);
    expect(Reflect.get(dom.window, "oldDecoderRan")).toBeUndefined();
    const control = document.querySelector<HTMLElement>(".rot18-email")!;
    vi.useFakeTimers();
    control.click();
    vi.advanceTimersByTime(150);
    expect(control.querySelector("a")?.getAttribute("href")).toBe(
      "mailto:team@example.com",
    );
    dom.window.close();
  });

  it("refreshes a stale marked decoder when adding masked controls", async () => {
    const result = await build(
      `<script id="previous-decoder" data-astro-email-obfuscation-decoder>
        window.oldDecoderRan = true;
      </script><p>team@example.com</p>`,
      { methods: ["masked"] },
    );
    const dom = rendered(result);
    try {
      const { document } = dom.window;
      expect(document.scripts).toHaveLength(1);
      expect(document.scripts[0].id).toBe("previous-decoder");
      expect(Reflect.get(dom.window, "oldDecoderRan")).toBeUndefined();
      const control = document.querySelector<HTMLElement>(".masked-email");
      if (!control) throw new Error("Missing masked reveal control");
      vi.useFakeTimers();
      control.click();
      vi.advanceTimersByTime(150);
      expect(control.querySelector("a")?.getAttribute("href")).toBe(
        "mailto:team@example.com",
      );
    } finally {
      dom.window.close();
    }
  });

  it("restores structured labels after double-click confirmation times out", async () => {
    const result = await build(
      `<a href="mailto:hello@example.com"><strong>Contact us</strong></a>`,
      {
        methods: ["js-interaction"],
      },
    );
    const dom = rendered(result);
    const control = dom.window.document.querySelector<HTMLElement>(
      ".js-interaction-email",
    )!;
    vi.useFakeTimers();
    control.click();
    vi.advanceTimersByTime(3000);
    expect(control.querySelector("strong")?.textContent).toBe("Contact us");
    control.click();
    control.click();
    vi.advanceTimersByTime(150);
    expect(control.querySelector("a strong")?.textContent).toBe("Contact us");
    dom.window.close();
  });

  it("replaces mailto links in link mode while preserving labels and keyboard access", async () => {
    const html = `<body>
      <a class="contact" href="mailto:link@example.com"
        aria-label="Email the team" aria-describedby="contact-note">
        <svg aria-hidden="true"><path d="M0 0"/></svg><strong>Email us</strong>
      </a>
      <p id="contact-note">text@example.com</p>
    </body>`;
    const links = await build(html, { target: "link" });
    const dom = rendered(links);
    const document = dom.window.document;
    expect(document.querySelector("p")?.textContent).toBe("text@example.com");
    const reveal = document.querySelector(".rot18-email") as HTMLElement;
    expect(reveal?.closest("a")).toBeNull();
    expect(reveal.querySelector("strong")?.textContent).toBe("Email us");
    expect(reveal.querySelector("svg path")).not.toBeNull();
    expect(dom.window.getComputedStyle(reveal).cursor).toBe("pointer");
    reveal.focus();
    vi.useFakeTimers();
    reveal.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    vi.advanceTimersByTime(170);
    const link = reveal.querySelector("a");
    expect(link?.getAttribute("href")).toBe("mailto:link@example.com");
    expect(link?.getAttribute("aria-label")).toBe("Email the team");
    expect(link?.getAttribute("aria-describedby")).toBe("contact-note");
    expect(link?.querySelector("strong")?.textContent).toBe("Email us");
    expect(link?.querySelector("svg path")).not.toBeNull();
    expect(document.activeElement).toBe(link);
    expect(reveal.hasAttribute("tabindex")).toBe(false);
    const enter = new dom.window.KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    link?.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    dom.window.close();
  });

  it.each([
    "js-concat",
    "js-interaction",
    "css-hidden",
    "reverse",
    "base64",
    "deconstruct",
  ] as const)("reveals a functioning mailto link with %s", async (method) => {
    const result = await build(`<body><p>hello@example.com</p></body>`, {
      methods: [method],
    });
    const dom = rendered(result);
    const element = dom.window.document.querySelector(
      "p > span",
    ) as HTMLElement;
    expect(element).not.toBeNull();
    if (method === "reverse") {
      expect(dom.window.getComputedStyle(element).unicodeBidi).toBe(
        "bidi-override",
      );
    }
    element.focus();
    vi.useFakeTimers();
    element.click();
    if (method === "js-interaction") {
      expect(element.querySelector("a")).toBeNull();
      element.click();
    }
    vi.advanceTimersByTime(method === "css-hidden" ? 520 : 170);
    const link = element.querySelector("a");
    expect(link?.getAttribute("href")).toBe("mailto:hello@example.com");
    expect(dom.window.document.activeElement).toBe(link);
    if (method === "reverse") {
      expect(dom.window.getComputedStyle(element).unicodeBidi).not.toBe(
        "bidi-override",
      );
      expect(dom.window.getComputedStyle(element).direction).not.toBe("rtl");
    }
    dom.window.close();
  });

  it("restores the label and allows retry after a malformed confirmation payload", async () => {
    const result = await build("<p>hello@example.com</p>", {
      methods: ["js-interaction"],
      placeholder: "Show contact address",
    });
    const dom = rendered(result);
    try {
      vi.useFakeTimers();
      const control = dom.window.document.querySelector<HTMLElement>(
        ".js-interaction-email",
      )!;
      const validPayload = control.getAttribute("data-encoded")!;
      const log = vi.spyOn(dom.window.console, "error");
      control.setAttribute("data-encoded", "!");
      control.click();
      control.click();
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining("data-encoded"),
        expect.objectContaining({ name: "InvalidCharacterError" }),
      );
      expect(control.textContent).toBe("Show contact address");
      control.setAttribute("data-encoded", validPayload);
      control.click();
      expect(control.textContent).toBe("Click again to confirm");
      control.click();
      vi.advanceTimersByTime(150);
      expect(control.querySelector("a")?.getAttribute("href")).toBe(
        "mailto:hello@example.com",
      );
      log.mockRestore();
    } finally {
      dom.window.close();
    }
  });

  it("keeps reverse emails usable when fallbacks are disabled", async () => {
    const result = await build(`<body><p>hello@example.com</p></body>`, {
      methods: ["reverse"],
      includeFallbacks: false,
    });
    const dom = rendered(result);
    const element = dom.window.document.querySelector(
      ".reverse-email-data",
    ) as HTMLElement;
    expect(element.textContent).toBe("[Click to reveal email]");
    expect(dom.window.getComputedStyle(element).display).not.toBe("none");
    vi.useFakeTimers();
    element.click();
    vi.advanceTimersByTime(170);
    expect(element.querySelector("a")?.getAttribute("href")).toBe(
      "mailto:hello@example.com",
    );
    dom.window.close();
  });

  it("renders a complete readable SVG address", async () => {
    const result = await build(`<body><p>hello@example.com</p></body>`, {
      methods: ["svg"],
    });
    const dom = rendered(result);
    const svg = dom.window.document.querySelector("p svg");
    expect(svg?.getAttribute("aria-label")).toBe(
      "Email address: hello@example.com",
    );
    expect(
      Array.from(
        svg?.querySelectorAll("text") || [],
        (letter) => letter.textContent,
      ).join(""),
    ).toBe("hello@example.com");
    dom.window.close();
  });

  it("generates a redirect without exposing the address in HTML", async () => {
    const result = await build(
      `<body><a href="mailto:hello@example.com"><strong>Email the team</strong></a></body>`,
      {
        methods: ["http-redirect"],
        redirectBaseUrl: "/api/email",
      },
    );
    const dom = rendered(result);
    const link = dom.window.document.querySelector(".http-redirect-email");
    expect(link?.getAttribute("href")).toBe(
      `/api/email?e=${encodeURIComponent(Buffer.from("hello@example.com").toString("base64"))}`,
    );
    expect(link?.querySelector("strong")?.textContent).toBe("Email the team");
    expect(result).not.toContain("hello@example.com");
    dom.window.close();
  });

  it("uses the selected last method without requiring options for unused methods", async () => {
    const result = await build(`<body><p>hello@example.com</p></body>`, {
      methods: ["http-redirect", "rot18"],
    });
    const dom = rendered(result);
    expect(dom.window.document.querySelector(".rot18-email")).not.toBeNull();
    expect(
      dom.window.document.querySelector(".http-redirect-email"),
    ).toBeNull();
    dom.window.close();
  });

  it("resets a global path exclusion across pages and honors address exclusions", async () => {
    const html = `<body><p>keep@example.com and valid@example.com</p></body>`;
    const dir = await outputDirectory();
    const skipped = ["skip-first.html", "skip-second.html"];
    await Promise.all(
      [...skipped, "index.html"].map((file) =>
        writeFile(path.join(dir, file), html),
      ),
    );
    expect(
      await build(
        html,
        { excludePathPattern: "skip-.*\\.html$" },
        "skip-string.html",
      ),
    ).toBe(html);
    await processOutput(dir, {
      excludePathPattern: /skip-.*\.html$/g,
      excludeAddresses: ["keep@example.com"],
    });
    for (const file of skipped)
      expect(await readFile(path.join(dir, file), "utf8")).toBe(html);
    const included = await readFile(path.join(dir, "index.html"), "utf8");
    expect(included).toContain("keep@example.com");
    expect(included).not.toContain("valid@example.com");
  });

  it("processes nested pages without entering reserved output directories", async () => {
    const source = "<p>team@example.com</p>";
    const dir = await outputDirectory();
    const page = "contact/index.html";
    const reserved = ["assets", "_astro", "node_modules", ".git"].map(
      (name) => `${name}/index.html`,
    );
    for (const name of [page, ...reserved]) {
      const file = path.join(dir, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, source);
    }

    await processOutput(dir);

    expect(await readFile(path.join(dir, page), "utf8")).toContain(
      'class="rot18-email"',
    );
    for (const name of reserved) {
      expect(await readFile(path.join(dir, name), "utf8")).toBe(source);
    }
  });

  it("fails the build with the path and filesystem cause when output is unreadable", async () => {
    const dir = path.join(await outputDirectory(), "missing");
    await expect(processOutput(dir)).rejects.toMatchObject({
      message: `Email obfuscation: Failed to read directory ${dir}`,
      cause: { code: "ENOENT" },
    });
  });
});
