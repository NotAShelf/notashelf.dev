import type { AstroIntegration } from "astro";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  defaultTreeAdapter,
  html,
  parse,
  parseFragment,
  serializeOuter,
  type DefaultTreeAdapterTypes,
} from "parse5";

export type ObfuscationMethod =
  | "rot18"
  | "masked"
  | "js-concat"
  | "js-interaction"
  | "svg"
  | "css-hidden"
  | "http-redirect"
  | "reverse"
  | "base64"
  | "deconstruct";

type ProcessingTarget = "text" | "link" | "both";
type ChildNode = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

interface AstroEmailObfuscationOptions {
  /** Only the last method in the array is used. */
  methods?: ObfuscationMethod[];
  target?: ProcessingTarget;
  dev?: boolean;
  excludeSelector?: string;
  placeholder?: string;
  redirectBaseUrl?: string;
  includeFallbacks?: boolean;
  excludePathPattern?: RegExp | string;
  excludeAddresses?: string[];
}

const { appendChild, createElement, insertText, isElementNode, isTextNode } =
  defaultTreeAdapter;
const DECODER_PATH = new URL("./decoder.js", import.meta.url);
const DECODER_ATTRIBUTE = "data-astro-email-obfuscation-decoder";
const DECODER_SCRIPT_TYPES = [
  "",
  "text/javascript",
  "application/javascript",
  "module",
];
const LEGACY_DECODER_HEADER = new RegExp(
  String.raw`^\s*/\*\*\s*\* Email Obfuscation Decoder - ` +
    String.raw`Client-side JavaScript for Astro Email\s*` +
    String.raw`\* Obfuscation integration\.`,
);
const SELECTOR_NAME = /^[\w-]+$/;
const SKIPPED_DIRECTORIES = ["node_modules", ".git", "assets", "_astro"];
const SKIPPED_ELEMENTS = {
  iframe: true,
  noembed: true,
  noframes: true,
  noscript: true,
  plaintext: true,
  select: true,
  style: true,
  template: true,
  textarea: true,
  title: true,
  xmp: true,
};
const INTERACTIVE_ELEMENTS = ["a", "button", "label", "summary"];
const OBFUSCATION_CLASSES = {
  "rot18-email": true,
  "masked-email": true,
  "b64-email": true,
  "reverse-email": true,
  "reverse-email-data": true,
  "deconstructed-email": true,
  "js-concat-email": true,
  "js-interaction-email": true,
  "svg-email": true,
  "css-hidden-email": true,
  "http-redirect-email": true,
};
const LABEL_ATTRIBUTES = [
  "id",
  "title",
  "aria-label",
  "aria-labelledby",
  "aria-describedby",
  "lang",
  "dir",
];
// Local hosts and systemd instance names can look like public email addresses.
const NON_EMAIL_SUFFIXES = [
  "service",
  "socket",
  "target",
  "mount",
  "timer",
  "slice",
  "scope",
  "device",
  "swap",
  "path",
  "local",
  "lan",
  "home",
  "internal",
  "corp",
  "hole",
  "localhost",
  "test",
  "invalid",
  "arpa",
];
const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;",
};
const LOCAL_PART_CHARS = "a-z0-9!#$%&'*+/=?^_`{|}~";
const LOCAL_PART_ATOM = `[${LOCAL_PART_CHARS}-]+`;
const EMAIL_TEXT = new RegExp(
  `(?<![${LOCAL_PART_CHARS}.@-])` +
    `[${LOCAL_PART_CHARS}-][${LOCAL_PART_CHARS}.-]*` +
    String.raw`@[a-z0-9.-]+\.[a-z0-9-]+`,
  "gi",
);
const DOMAIN_EDGE = "[a-z0-9]";
const DOMAIN_TAIL = "[a-z0-9-]{0,61}" + DOMAIN_EDGE;
const DOMAIN_LABEL = DOMAIN_EDGE + "(?:" + DOMAIN_TAIL + ")?";
const EMAIL_ADDRESS = new RegExp(
  String.raw`^${LOCAL_PART_ATOM}(?:\.${LOCAL_PART_ATOM})*@` +
    String.raw`(?:${DOMAIN_LABEL}\.)+` +
    /(?:[a-z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])$/.source,
  "i",
);

function rot18(text: string): string {
  return text.replace(/[a-zA-Z0-9]/g, (char) => {
    const code = char.charCodeAt(0);
    if (char >= "0" && char <= "9") {
      return String.fromCharCode(((code - 48 + 5) % 10) + 48);
    }
    const start = char <= "Z" ? 65 : 97;
    return String.fromCharCode(((code - start + 13) % 26) + start);
  });
}

function base64Encode(text: string): string {
  return Buffer.from(text).toString("base64");
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
}

function generateUniqueId(email: string, method: string): string {
  const content = `${email}|${method}`;
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    hash = ((hash << 5) - hash + content.charCodeAt(i)) | 0;
  }
  return "obf_" + Math.abs(hash).toString(16).slice(0, 8);
}

function attribute(element: Element, name: string): string | undefined {
  return element.attrs.find((attr) => attr.name === name)?.value;
}

function setAttribute(element: Element, name: string, value: string): void {
  const attr = element.attrs.find((attr) => attr.name === name);
  if (attr) attr.value = value;
  else element.attrs.push({ name, value });
}

function isInlineDecoder(node: Element): boolean {
  if (!node.sourceCodeLocation?.endTag) return false;
  if (attribute(node, "src") !== undefined) return false;

  const type = attribute(node, "type")?.trim().toLowerCase() ?? "";
  if (!DECODER_SCRIPT_TYPES.includes(type)) return false;

  const text = node.childNodes[0];
  if (!text || !isTextNode(text)) return false;
  return (
    attribute(node, DECODER_ATTRIBUTE) !== undefined ||
    LEGACY_DECODER_HEADER.test(text.value)
  );
}

function mailtoAddress(anchor: Element): string | undefined {
  // Match the browser's normalization of URL attributes before parsing mailto.
  const href = (attribute(anchor, "href") ?? "")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: URL parsing trims C0 controls and spaces.
    .replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "")
    .replace(/[\t\r\n]/g, "");
  const recipient = /^mailto:([^?#]+)$/i.exec(href)?.[1];
  if (recipient) {
    try {
      return decodeURIComponent(recipient);
    } catch {
      // A malformed URI is not a simple mailto link.
    }
  }
}

function compilePathPattern(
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

function preserveMailtoLabel(
  anchor: Element,
  control: Element,
  email: string,
  method: ObfuscationMethod,
  placeholder: string,
): Element {
  const plainAddress = email.toLowerCase();
  const safe = (value: string) => {
    // Recipients are ASCII. Check percent escapes even next to malformed ones.
    const decoded = value.replace(/%([\da-f]{2})/gi, (_, byte: string) =>
      String.fromCharCode(Number.parseInt(byte, 16)),
    );
    return (
      !value.toLowerCase().includes(plainAddress) &&
      !decoded.toLowerCase().includes(plainAddress)
    );
  };
  const interactive = method !== "svg" && method !== "http-redirect";
  let labelledControl = control;

  if (
    anchor.childNodes.some(
      (node) =>
        isElementNode(node) ||
        (isTextNode(node) &&
          node.value.trim() &&
          node.value.trim().toLowerCase() !== plainAddress),
    )
  ) {
    const label = createElement("span", html.NS.HTML, []);
    const addressPattern = new RegExp(
      email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "gi",
    );
    const redaction = interactive
      ? `<span data-astro-email-address>${placeholder}</span>`
      : placeholder;

    function isSvgLabelMetadata(node: Element): boolean {
      return (
        node.namespaceURI === html.NS.SVG &&
        ["title", "desc", "style"].includes(node.tagName)
      );
    }

    function isLabelElement(node: ChildNode): node is Element {
      return (
        isElementNode(node) &&
        node.tagName !== "script" &&
        (!Object.hasOwn(SKIPPED_ELEMENTS, node.tagName) ||
          isSvgLabelMetadata(node))
      );
    }

    function labelText(node: ChildNode): string {
      if (isTextNode(node)) return node.value;
      if (!isLabelElement(node) || isSvgLabelMetadata(node)) return "";
      return node.childNodes.map(labelText).join("");
    }

    // Match across formatting boundaries, but insert only one marker per address.
    const matches = anchor.childNodes
      .map(labelText)
      .join("")
      .matchAll(addressPattern);
    let match = matches.next().value;
    let offset = 0;

    function appendLabel(parent: Element, node: ChildNode): void {
      if (isTextNode(node)) {
        const start = offset;
        offset += node.value.length;
        if (match && match.index < offset) {
          let markup = "";
          let cursor = start;
          while (match && match.index < offset) {
            const end = match.index + match[0].length;
            if (match.index >= start) {
              markup += escapeHtml(
                node.value.slice(cursor - start, match.index - start),
              );
              markup += redaction;
            }
            cursor = Math.min(end, offset);
            if (end > offset) break;
            match = matches.next().value;
          }
          markup += escapeHtml(node.value.slice(cursor - start));
          for (const part of parseFragment(markup).childNodes)
            appendChild(parent, part);
          return;
        }
      } else if (isLabelElement(node)) {
        node.attrs = node.attrs.filter((attr) => safe(attr.value));
        const children = node.childNodes;
        node.childNodes = [];
        if (isSvgLabelMetadata(node)) {
          // SVG metadata is separate from the visible label and cannot use HTML reveal markers.
          const text = children.map(labelText).join("");
          if (node.tagName === "style" && !safe(text)) return;
          const redacted = text.replace(addressPattern, "email address");
          insertText(node, safe(redacted) ? redacted : "Email address");
        } else {
          for (const child of children) appendLabel(node, child);
        }
      } else {
        // Comments and skipped subtrees aren't part of the visible label.
        return;
      }
      appendChild(parent, node);
    }

    for (const node of anchor.childNodes) appendLabel(label, node);
    if (interactive) {
      setAttribute(label, "data-astro-email-label", "");
      if (method === "css-hidden") {
        setAttribute(label, "class", "placeholder-text");
        control.childNodes.pop();
      } else {
        control.childNodes = [];
        if (method === "reverse")
          control.attrs = control.attrs.filter((attr) => attr.name !== "style");
      }
      appendChild(control, label);
    } else if (method === "http-redirect") {
      control.childNodes = [];
      for (const child of label.childNodes) appendChild(control, child);
    } else {
      labelledControl = label;
      insertText(label, " ");
      appendChild(label, control);
    }
  }

  const className = attribute(anchor, "class");
  if (className && safe(className)) {
    const classes = attribute(labelledControl, "class");
    setAttribute(
      labelledControl,
      "class",
      classes ? `${classes} ${className}` : className,
    );
  }
  for (const name of LABEL_ATTRIBUTES) {
    const value = attribute(anchor, name);
    if (
      !value ||
      !safe(value) ||
      (method === "svg" && name === "aria-label" && labelledControl === control)
    )
      continue;
    setAttribute(labelledControl, name, value);
    if (interactive && name === "aria-label") {
      setAttribute(control, "data-astro-email-aria-label", value);
    }
  }
  return labelledControl;
}

export default function astroEmailObfuscation(
  userOptions: AstroEmailObfuscationOptions = {},
): AstroIntegration {
  const methods: readonly ObfuscationMethod[] = userOptions.methods ?? [
    "rot18",
  ];
  const method = methods.at(-1)!;
  const target = userOptions.target || "both";
  const placeholder = escapeHtml(
    userOptions.placeholder || "[Click to reveal email]",
  );
  const includeFallbacks = userOptions.includeFallbacks !== false;
  const excludePathPattern = compilePathPattern(userOptions.excludePathPattern);
  const excludedAddresses = new Set(userOptions.excludeAddresses);
  const excludedSelectors = (userOptions.excludeSelector || ".no-obfuscate")
    .split(",")
    .flatMap((selector) => {
      const [tag, kind, value, extra] = selector.trim().split(/([.#])/);
      if (extra !== undefined || (!tag && !kind)) return [];
      if (tag && !SELECTOR_NAME.test(tag)) return [];
      if (kind && !SELECTOR_NAME.test(value)) return [];
      return [{ tag: tag.toLowerCase(), kind, value }];
    });

  if (method === "http-redirect" && !userOptions.redirectBaseUrl) {
    throw new Error(
      "redirectBaseUrl is required when using http-redirect method",
    );
  }

  const obfuscationMethods = {
    rot18: (email: string) => {
      const id = generateUniqueId(email, "rot18");
      const encoded = escapeHtml(rot18(email));
      const readable = email.replace("@", " [at] ").replaceAll(".", " [dot] ");
      const fallback = includeFallbacks
        ? `<noscript><span>${escapeHtml(readable)}</span></noscript>`
        : "";
      return (
        `<span id="${id}" class="rot18-email" data-email="${encoded}" ` +
        'role="button" tabindex="0" aria-label="Click to reveal email address" ' +
        `title="Email address obfuscated for privacy">${placeholder}</span>` +
        fallback
      );
    },
    masked: (email: string) => {
      const bytes = Buffer.from(email, "ascii");
      const mask = randomBytes(bytes.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] ^= mask[i];
      // The browser gets both halves; this obscures the address, not access to it.
      const payload = Buffer.concat([mask, bytes]).toString("base64");
      const fallback = includeFallbacks
        ? "<noscript><span>[JavaScript required for email]</span></noscript>"
        : "";
      return (
        `<span class="masked-email" data-email-mask="${payload}" ` +
        'role="button" tabindex="0" aria-label="Click to reveal email address">' +
        `${placeholder}</span>${fallback}`
      );
    },
    "js-concat": (email: string) => {
      const [localPart, domain] = email.split("@");
      const id = generateUniqueId(email, "js-concat");
      const fallback = includeFallbacks
        ? `<noscript><span>[Email hidden - JavaScript required]</span></noscript>`
        : "";
      return (
        `<span id="${id}" class="js-concat-email" ` +
        `data-p1="${escapeHtml(localPart)}" data-p2="${escapeHtml(domain)}" ` +
        'role="button" tabindex="0" aria-label="Click to reveal email address">' +
        `${placeholder}</span>${fallback}`
      );
    },
    "js-interaction": (email: string) => {
      const id = generateUniqueId(email, "js-interaction");
      const fallback = includeFallbacks
        ? `<noscript><span>[Email requires interaction - JavaScript needed]</span></noscript>`
        : "";
      const encoded = base64Encode(email);
      return (
        `<span id="${id}" class="js-interaction-email" data-encoded="${encoded}" ` +
        'role="button" tabindex="0" ' +
        'aria-label="Click or press Enter to reveal email address" ' +
        `title="Click to reveal email">${placeholder}</span>${fallback}`
      );
    },
    svg: (email: string) => {
      const id = generateUniqueId(email, "svg");
      let svgContent = "";
      for (let i = 0; i < email.length; i++) {
        const x = i * 8 + 5;
        const character = escapeHtml(email[i]);
        svgContent +=
          `<text x="${x}" y="15" font-family="monospace" font-size="14">` +
          `${character}</text>`;
      }
      const fallback = includeFallbacks
        ? `<noscript><span>[Email in SVG format - not accessible without graphics]</span></noscript>`
        : "";
      const width = email.length * 8 + 10;
      return (
        `<svg id="${id}" class="svg-email" width="${width}" height="20" ` +
        `role="img" aria-label="Email address: ${escapeHtml(email)}" ` +
        `style="vertical-align: middle;">${svgContent}</svg>${fallback}`
      );
    },
    "css-hidden": (email: string) => {
      const id = generateUniqueId(email, "css-hidden");
      let hiddenChars = "";
      for (let i = 0; i < email.length; i++) {
        const character = escapeHtml(email[i]);
        hiddenChars +=
          `<span class="hidden-char" data-pos="${i}" style="display: none;">` +
          `${character}</span>`;
      }
      const fallback = includeFallbacks
        ? `<noscript><span>[Email hidden with CSS - JavaScript required]</span></noscript>`
        : "";
      return (
        `<span id="${id}" class="css-hidden-email" ` +
        'role="button" tabindex="0" aria-label="Click to reveal email address">' +
        `${hiddenChars}<span class="placeholder-text">${placeholder}</span>` +
        `</span>${fallback}`
      );
    },
    "http-redirect": (email: string) => {
      const encoded = encodeURIComponent(base64Encode(email));
      const redirectUrl = `${userOptions.redirectBaseUrl}?e=${encoded}`;
      return (
        `<a href="${escapeHtml(redirectUrl)}" class="http-redirect-email" ` +
        `title="Contact via email">${placeholder}</a>`
      );
    },
    reverse: (email: string) => {
      const reversed = escapeHtml(email.split("").reverse().join(""));
      const id = generateUniqueId(email, "reverse");
      if (includeFallbacks) {
        return (
          `<span id="${id}" class="reverse-email" data-reversed="${reversed}" ` +
          'role="button" tabindex="0" ' +
          'aria-label="Email address reversed - click to reveal normally" ' +
          'title="Email address reversed for privacy" ' +
          'style="unicode-bidi: bidi-override; direction: rtl; cursor: pointer;">' +
          `${reversed}</span>`
        );
      }
      return (
        `<span id="${id}" class="reverse-email-data" data-reversed="${reversed}" ` +
        'role="button" tabindex="0" aria-label="Click to reveal email address">' +
        `${placeholder}</span>`
      );
    },
    base64: (email: string) => {
      const id = generateUniqueId(email, "base64");
      const fallback = includeFallbacks
        ? `<noscript><span>[Base64 encoded email - JavaScript required]</span></noscript>`
        : "";
      const encoded = base64Encode(email);
      return (
        `<span id="${id}" class="b64-email" data-obfuscated-email="${encoded}" ` +
        'role="button" tabindex="0" aria-label="Click to reveal email address" ' +
        `title="Email address obfuscated for privacy">${placeholder}</span>` +
        fallback
      );
    },
    deconstruct: (email: string) => {
      const id = generateUniqueId(email, "deconstruct");
      const fallback = includeFallbacks
        ? `<noscript><span>[Deconstructed email - JavaScript required]</span></noscript>`
        : "";
      const parts = escapeHtml(JSON.stringify(email.split("")));
      return (
        `<span id="${id}" class="deconstructed-email" data-parts='${parts}' ` +
        'role="button" tabindex="0" aria-label="Click to reveal email address" ' +
        `title="Email address obfuscated for privacy">${placeholder}</span>` +
        fallback
      );
    },
  } satisfies Record<ObfuscationMethod, (email: string) => string>;

  function eligible(email: string): boolean {
    return (
      email.length <= 254 &&
      email.indexOf("@") <= 64 &&
      EMAIL_ADDRESS.test(email) &&
      !excludedAddresses.has(email) &&
      !NON_EMAIL_SUFFIXES.includes(
        email.slice(email.lastIndexOf(".") + 1).toLowerCase(),
      )
    );
  }

  function isExcluded(element: Element): boolean {
    const classes = (attribute(element, "class") || "").split(/\s+/);
    return (
      attribute(element, "data-obfuscated-email") !== undefined ||
      classes.some((name) => Object.hasOwn(OBFUSCATION_CLASSES, name)) ||
      excludedSelectors.some(
        ({ tag, kind, value }) =>
          (!tag || tag === element.tagName) &&
          (!kind ||
            (kind === "."
              ? classes.includes(value)
              : attribute(element, "id") === value)),
      )
    );
  }

  function processHTMLContent(content: string, decoderScript: string) {
    const document = parse(content, { sourceCodeLocationInfo: true });
    const patches: { start: number; end: number; text: string }[] = [];
    let emailCount = 0;
    let existingDecoder: Element | undefined;
    let bodyEnd: number | undefined;
    let bodyStart: number | undefined;
    let headInsertion: number | undefined;

    function patchMailto(node: Element): boolean {
      const location = node.sourceCodeLocation;
      if (!location?.startTag || !location.endTag) return false;

      const email = mailtoAddress(node);
      if (!email || !eligible(email)) return false;

      const markup = obfuscationMethods[method](email);
      const nodes = parseFragment(markup).childNodes;
      const control = nodes[0];
      if (!isElementNode(control))
        throw new Error(`Invalid obfuscation markup for ${method}`);
      nodes[0] = preserveMailtoLabel(node, control, email, method, placeholder);
      patches.push({
        start: location.startTag.startOffset,
        end: location.endTag.endOffset,
        text: nodes.map((node) => serializeOuter(node)).join(""),
      });
      emailCount++;
      return true;
    }

    function visitElement(node: Element, skip: boolean): void {
      const { tagName, sourceCodeLocation: location } = node;
      if (tagName === "script") {
        if (!existingDecoder && isInlineDecoder(node)) existingDecoder = node;
        return;
      }
      if (tagName === "body") {
        bodyEnd = location?.endTag?.startOffset;
        bodyStart = location?.startTag?.endOffset;
      } else if (tagName === "head" && location) {
        const { endTag, startTag } = location;
        headInsertion = endTag ? endTag.startOffset : startTag?.endOffset;
      }
      if (Object.hasOwn(SKIPPED_ELEMENTS, tagName)) return;

      const excluded = skip || isExcluded(node);
      if (
        !excluded &&
        target !== "text" &&
        tagName === "a" &&
        patchMailto(node)
      )
        return;
      visit(node, excluded || INTERACTIVE_ELEMENTS.includes(tagName));
    }

    function visit(parent: ParentNode, skip = false): void {
      for (const node of parent.childNodes) {
        if (isElementNode(node) && node.namespaceURI === html.NS.HTML) {
          visitElement(node, skip);
          continue;
        }
        if (skip || target === "link" || !isTextNode(node)) continue;
        if (!node.value.includes("@")) continue;

        const location = node.sourceCodeLocation;
        if (!location) continue;
        const raw = content.slice(location.startOffset, location.endOffset);
        const matchesSource = raw === node.value;
        // Foster-parented table text can share a node despite being separated by markup.
        if (!matchesSource && /<[a-z!?/]/i.test(raw)) continue;

        let markup = "";
        let end = 0;
        for (const match of node.value.matchAll(EMAIL_TEXT)) {
          let [email] = match;
          let { index } = match;
          if (
            email.startsWith("'") &&
            node.value[index + email.length] === "'"
          ) {
            email = email.slice(1);
            index++;
          }
          if (!eligible(email)) continue;
          const rendered = obfuscationMethods[method](email);
          if (matchesSource) {
            patches.push({
              start: location.startOffset + index,
              end: location.startOffset + index + email.length,
              text: rendered,
            });
          } else {
            markup += escapeHtml(node.value.slice(end, index)) + rendered;
            end = index + email.length;
          }
          emailCount++;
        }
        if (end) {
          patches.push({
            start: location.startOffset,
            end: location.endOffset,
            text: markup + escapeHtml(node.value.slice(end)),
          });
        }
      }
    }

    visit(document);
    if (!emailCount) return { content, emailCount };

    const decoderText = `\n${decoderScript}\n`;
    const existingDecoderText = existingDecoder?.childNodes[0];
    if (
      !existingDecoderText ||
      !isTextNode(existingDecoderText) ||
      existingDecoderText.value !== decoderText ||
      (existingDecoder &&
        attribute(existingDecoder, DECODER_ATTRIBUTE) === undefined)
    ) {
      const script =
        existingDecoder ?? createElement("script", html.NS.HTML, []);
      setAttribute(script, DECODER_ATTRIBUTE, "");
      script.childNodes = [];
      insertText(script, decoderText);

      const location = existingDecoder?.sourceCodeLocation;
      const afterDoctype = document.childNodes.find(
        defaultTreeAdapter.isDocumentTypeNode,
      )?.sourceCodeLocation?.endOffset;
      const insertion =
        bodyEnd ?? headInsertion ?? bodyStart ?? afterDoctype ?? 0;
      patches.push({
        start: location?.startOffset ?? insertion,
        end: location?.endOffset ?? insertion,
        text: serializeOuter(script),
      });
    }

    patches.sort((a, b) => a.start - b.start || a.end - b.end);
    let result = "";
    let end = 0;
    for (const patch of patches) {
      if (patch.start < end)
        throw new Error("Overlapping HTML source ranges for email obfuscation");
      result += content.slice(end, patch.start) + patch.text;
      end = patch.end;
    }
    return { content: result + content.slice(end), emailCount };
  }

  return {
    name: "astro-email-obfuscation",
    hooks: {
      "astro:config:setup": ({ logger }) => {
        if (!methods.length) {
          throw new Error("At least one obfuscation method is required");
        }
        for (const method of methods) {
          if (!Object.hasOwn(obfuscationMethods, method)) {
            const supportedMethods = Object.keys(obfuscationMethods).join(", ");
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

        const distPath = path.resolve(fileURLToPath(dir));
        const decoderScript = await fs
          .readFile(DECODER_PATH, "utf8")
          .catch((cause) => {
            throw new Error(
              "Email obfuscation: Failed to load decoder script",
              { cause },
            );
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
            const { content, emailCount } = processHTMLContent(
              source,
              decoderScript,
            );
            if (!emailCount) return 0;

            await fs.writeFile(filePath, content);
            logger.info(`Processed ${emailCount} emails in: ${relativePath}`);
            return emailCount;
          } catch (cause) {
            throw new Error(
              `Email obfuscation: Failed to process ${filePath}`,
              { cause },
            );
          }
        }

        async function processDirectory(dirPath: string): Promise<number> {
          const entries = await fs
            .readdir(dirPath, { withFileTypes: true })
            .catch((cause) => {
              throw new Error(
                `Email obfuscation: Failed to read directory ${dirPath}`,
                { cause },
              );
            });
          let total = 0;
          for (const entry of entries) {
            if (
              entry.isDirectory() &&
              !SKIPPED_DIRECTORIES.includes(entry.name)
            ) {
              total += await processDirectory(path.join(dirPath, entry.name));
              continue;
            }
            if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
            total += await processHTMLFile(path.join(dirPath, entry.name));
          }
          return total;
        }

        const totalProcessed = await processDirectory(distPath);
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
