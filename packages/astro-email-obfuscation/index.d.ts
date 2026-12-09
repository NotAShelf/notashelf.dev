import type { AstroIntegration } from "astro";

type ObfuscationMethod =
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

/**
 * Target types for email processing
 */
type ProcessingTarget = "text" | "link" | "both";

/**
 * Interface defining the options for the Astro Email Obfuscation integration.
 */
interface AstroEmailObfuscationOptions {
  /**
   * Obfuscation methods. Only the last method in the array is used.
   * @default ["rot18"]
   */
  methods?: ObfuscationMethod[];

  /**
   * Control which parts of HTML to process
   * - "text": Only process standalone email text
   * - "link": Only process mailto: links
   * - "both": Process both text and links
   * @default "both"
   */
  target?: ProcessingTarget;

  /**
   * Whether to process emails in development mode
   * @default false
   */
  dev?: boolean;

  /**
   * CSS selector for elements that should NOT be obfuscated
   * @default ".no-obfuscate"
   */
  excludeSelector?: string;

  /**
   * Regex pattern (string or RegExp) to exclude file paths from processing.
   * If a file path matches, it will not be obfuscated.
   */
  excludePathPattern?: RegExp | string;

  /**
   * Array of email addresses to exclude from obfuscation.
   * Any address in this list will be left as-is in the output.
   * Useful for whitelisting support addresses, public emails, etc.
   */
  excludeAddresses?: string[];

  /**
   * Custom placeholder text for clickable obfuscated emails
   * @default "[Click to reveal email]"
   */
  placeholder?: string;

  /**
   * Server redirect base URL for http-redirect method
   * Required when using "http-redirect" method
   * @example "/api/email-redirect"
   */
  redirectBaseUrl?: string;

  /**
   * Whether to include non-JavaScript fallbacks where possible
   * Improves accessibility but may reduce obfuscation effectiveness
   * @default true
   */
  includeFallbacks?: boolean;
}

/**
 * Astro integration function to obfuscate email addresses in the HTML output.
 */
declare function astroEmailObfuscation(
  userOptions?: AstroEmailObfuscationOptions,
): AstroIntegration;

export default astroEmailObfuscation;
export type { AstroEmailObfuscationOptions };
