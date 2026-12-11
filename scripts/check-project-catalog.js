import fs from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { glob } from "glob";
import { parse } from "smol-toml";
import {
  projectDataPath,
  projectFilePattern,
  projectSchema,
} from "../apps/notashelf.dev/src/lib/projects/project-record.ts";

const projectsDir = fileURLToPath(
  new URL(projectDataPath, new URL("../apps/notashelf.dev/", import.meta.url)),
);
const exemptionsFile = new URL(
  "../.github/project-catalog-exemptions.json",
  import.meta.url,
);
const yearMs = 365 * 24 * 60 * 60 * 1000;
const staleBefore = new Date(Date.now() - yearMs);

function githubRepoFromUrl(sourceUrl) {
  const match = sourceUrl.match(
    /^https:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?(?:[/?#].*)?$/,
  );
  if (!match) return null;

  return `${match[1]}/${match[2]}`.toLowerCase();
}

async function readExemptions() {
  try {
    const source = await fs.readFile(exemptionsFile, "utf8");
    return new Set(JSON.parse(source).map((r) => r.toLowerCase()));
  } catch (error) {
    if (error.code === "ENOENT") return new Set();
    throw error;
  }
}

async function github(pathname) {
  const headers = {
    accept: "application/vnd.github+json",
    "user-agent": "notashelf-dev-project-catalog-check",
  };

  if (process.env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const response = await fetch(`https://api.github.com${pathname}`, {
    headers,
  });

  if (!response.ok) {
    throw new Error(`${pathname}: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

async function listOwnerRepos(owner) {
  const repos = [];

  for (let page = 1; ; page++) {
    const batch = await github(
      `/users/${owner}/repos?type=owner&per_page=100&page=${page}`,
    );
    repos.push(...batch);
    if (batch.length < 100) break;
  }

  return repos;
}

async function main() {
  const files = (
    await glob(projectFilePattern, { cwd: projectsDir, nodir: true })
  ).sort();
  const exemptions = await readExemptions();
  const catalogedRepos = new Set();
  const errors = [];

  for (const file of files) {
    const fullPath = resolve(projectsDir, file);
    let project;
    try {
      project = projectSchema.parse(parse(await fs.readFile(fullPath, "utf8")));
    } catch (cause) {
      throw new Error(`Invalid project record: ${file}`, { cause });
    }
    const repo = githubRepoFromUrl(project.sourceUrl);
    if (!repo) continue;

    catalogedRepos.add(repo);

    if (project.featurable === false) continue;

    const remote = await github(`/repos/${repo}`);
    const pushedAt = new Date(remote.pushed_at);
    const shouldBeActive = !remote.archived && pushedAt >= staleBefore;

    if (project.active !== shouldBeActive) {
      const reason = remote.archived
        ? "archived on GitHub"
        : `last updated ${remote.pushed_at}`;
      errors.push(
        `${file}: active should be ${shouldBeActive} (${repo} is ${reason})`,
      );
    }
  }

  const owners = [
    ...new Set(
      (process.env.PROJECT_CATALOG_OWNERS ?? "NotAShelf")
        .split(",")
        .map((owner) => owner.trim())
        .filter(Boolean),
    ),
  ];

  for (const owner of owners) {
    for (const repo of await listOwnerRepos(owner)) {
      const name = repo.full_name.toLowerCase();
      const stale = new Date(repo.pushed_at) < staleBefore;
      if (repo.fork || repo.archived || stale) continue;
      if (catalogedRepos.has(name) || exemptions.has(name)) continue;

      errors.push(
        `${repo.full_name}: active public repo is missing from project TOML; add it or exempt it in .github/project-catalog-exemptions.json`,
      );
    }
  }

  if (errors.length > 0) {
    console.error(errors.map((error) => `- ${error}`).join("\n"));
    process.exit(1);
  }
}

await main();
