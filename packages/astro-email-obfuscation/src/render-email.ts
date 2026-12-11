import { randomBytes } from "node:crypto";
import type { ObfuscationMethod } from "./options.js";

interface RenderOptions {
  placeholder: string;
  includeFallbacks: boolean;
  redirectBaseUrl?: string;
}

const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;",
};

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

export function escapeHtml(text: string): string {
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

// These classes and payload attributes are consumed by the inlined decoder.
export const emailRenderers = {
  rot18: (email, { placeholder, includeFallbacks }) => {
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
  masked: (email, { placeholder, includeFallbacks }) => {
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
  "js-concat": (email, { placeholder, includeFallbacks }) => {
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
  "js-interaction": (email, { placeholder, includeFallbacks }) => {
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
  svg: (email, { placeholder, includeFallbacks }) => {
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
  "css-hidden": (email, { placeholder, includeFallbacks }) => {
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
  "http-redirect": (email, { placeholder, redirectBaseUrl }) => {
    const encoded = encodeURIComponent(base64Encode(email));
    const redirectUrl = `${redirectBaseUrl}?e=${encoded}`;
    return (
      `<a href="${escapeHtml(redirectUrl)}" class="http-redirect-email" ` +
      `title="Contact via email">${placeholder}</a>`
    );
  },
  reverse: (email, { placeholder, includeFallbacks }) => {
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
  base64: (email, { placeholder, includeFallbacks }) => {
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
  deconstruct: (email, { placeholder, includeFallbacks }) => {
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
} satisfies Record<
  ObfuscationMethod,
  (email: string, options: RenderOptions) => string
>;
