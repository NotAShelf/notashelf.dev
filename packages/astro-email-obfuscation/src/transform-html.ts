import {
  defaultTreeAdapter,
  html,
  parse,
  parseFragment,
  serializeOuter,
  type DefaultTreeAdapterTypes,
} from "parse5";
import type {
  AstroEmailObfuscationOptions,
  ObfuscationMethod,
  ProcessingTarget,
} from "./options.js";
import { emailRenderers, escapeHtml } from "./render-email.ts";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;
type TextNode = DefaultTreeAdapterTypes.TextNode;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

const { appendChild, createElement, insertText, isElementNode, isTextNode } =
  defaultTreeAdapter;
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
  if (!recipient) return undefined;

  try {
    return decodeURIComponent(recipient);
  } catch (error) {
    if (error instanceof URIError) return undefined;
    throw error;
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

    function appendTextLabel(
      parent: Element,
      node: DefaultTreeAdapterTypes.TextNode,
    ): void {
      const start = offset;
      offset += node.value.length;
      if (!match || match.index >= offset) {
        appendChild(parent, node);
        return;
      }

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
      for (const part of parseFragment(markup).childNodes) {
        appendChild(parent, part);
      }
    }

    function appendLabel(parent: Element, node: ChildNode): void {
      if (isTextNode(node)) {
        appendTextLabel(parent, node);
        return;
      }
      if (!isLabelElement(node)) return;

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

export function createHTMLTransform(
  userOptions: AstroEmailObfuscationOptions,
  method: ObfuscationMethod,
  target: ProcessingTarget,
) {
  const placeholder = escapeHtml(
    userOptions.placeholder || "[Click to reveal email]",
  );
  const renderOptions = {
    placeholder,
    includeFallbacks: userOptions.includeFallbacks !== false,
    get redirectBaseUrl() {
      return userOptions.redirectBaseUrl;
    },
  };
  const render = (email: string) =>
    emailRenderers[method](email, renderOptions);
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

  return function transformHTML(content: string, decoderScript: string) {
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

      const markup = render(email);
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

    function patchText(node: TextNode): void {
      if (!node.value.includes("@")) return;

      const location = node.sourceCodeLocation;
      if (!location) return;
      const raw = content.slice(location.startOffset, location.endOffset);
      const matchesSource = raw === node.value;
      // Foster-parented table text can share a node despite being separated by markup.
      if (!matchesSource && /<[a-z!?/]/i.test(raw)) return;

      let markup = "";
      let end = 0;
      for (const match of node.value.matchAll(EMAIL_TEXT)) {
        let [email] = match;
        let { index } = match;
        if (email.startsWith("'") && node.value[index + email.length] === "'") {
          email = email.slice(1);
          index++;
        }
        if (!eligible(email)) continue;
        const rendered = render(email);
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
        } else if (!skip && target !== "link" && isTextNode(node)) {
          patchText(node);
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
  };
}
