import type { Options as CSSNanoOptions } from "cssnano";
import type { AcceptedPlugin, ProcessOptions } from "postcss";
import type { ExtractorResult, UserDefinedOptions } from "purgecss";

export interface PostCSSConfig {
  plugins?: AcceptedPlugin[];
  options?: ProcessOptions;
}

export type PurgeOptions = Omit<Partial<UserDefinedOptions>, "extractors"> & {
  extractors?: {
    extensions: string[];
    extractor: (content: string) => ExtractorResult | Promise<ExtractorResult>;
  }[];
};

export interface PurgeCSSIntegrationOptions {
  purgeCSS?: PurgeOptions;
  cssnano?: boolean | CSSNanoOptions;
  postcss?: PostCSSConfig;
  safelist?: string[];
  blocklist?: string[];
  keyframes?: boolean;
  fontFace?: boolean;
}

export type { CSSNanoOptions };
