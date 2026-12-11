import type { AstroIntegration } from "astro";
import type { AstroEmailObfuscationOptions } from "./src/options.js";

/**
 * Astro integration function to obfuscate email addresses in the HTML output.
 */
declare function astroEmailObfuscation(
  userOptions?: AstroEmailObfuscationOptions,
): AstroIntegration;

export default astroEmailObfuscation;
export type { AstroEmailObfuscationOptions };
