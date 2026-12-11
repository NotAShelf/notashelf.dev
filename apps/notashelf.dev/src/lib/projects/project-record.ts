import { z } from "astro/zod";

export const projectDataPath = "./src/data/projects";
export const projectFilePattern = "**/[^_]*.toml";

export const projectSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  sourceUrl: z.string(),
  startDate: z.coerce.date().optional(),
  tags: z.array(z.string()).default([]),
  active: z.boolean().default(true),
  featurable: z.boolean().default(true),
});
