import { getCollection } from "astro:content";
import type { APIRoute } from "astro";

export const GET: APIRoute = async () => {
  const allProjects = await getCollection("projects");
  const projects = allProjects
    .map(({ id, body, data: { category, ...data } }) => ({
      ...data,
      id,
      body,
      link: data.sourceUrl,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return new Response(JSON.stringify(projects, null, 2), {
    headers: { "Content-Type": "application/json" },
  });
};
