import type { AstroIntegration } from "astro";
import type { PurgeCSSIntegrationOptions } from "./options.js";

declare function purgeCSSIntegration(
  options?: PurgeCSSIntegrationOptions,
): AstroIntegration;
export default purgeCSSIntegration;
export { purgeCSSIntegration };
export type {
  PurgeCSSIntegrationOptions,
  CSSNanoOptions,
  PostCSSConfig,
} from "./options.js";
