import { getCollection, type CollectionEntry } from "astro:content";
import {
  ARCHIVE_PATH,
  ARCHIVE_POSTS_PER_PAGE,
  POSTS_PATH,
} from "./postConstants";

export type PostEntry = CollectionEntry<"posts">;
type PostSection = typeof POSTS_PATH | typeof ARCHIVE_PATH;

function getPostSection(post: PostEntry): PostSection {
  return post.data.archived ? ARCHIVE_PATH : POSTS_PATH;
}

export function getPostPath(post: PostEntry): string {
  return `${getPostSection(post)}/${post.id}`;
}

function getPublicPosts(section?: PostSection) {
  return getCollection(
    "posts",
    (post) =>
      !post.data.draft &&
      (section === undefined || getPostSection(post) === section),
  );
}

export async function getPostStaticPaths(section: PostSection) {
  const posts = await getPublicPosts(section);
  return posts.map((entry) => ({
    params: { slug: entry.id },
    props: { entry },
  }));
}

export async function getPublishedPosts() {
  return (await getPublicPosts()).sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  );
}

const SIGNIFICANT_UPDATE_MS = 7 * 24 * 60 * 60 * 1000;

export function getSignificantUpdate(
  date: Date,
  updated?: Date,
): Date | undefined {
  return updated && updated.getTime() - date.getTime() > SIGNIFICANT_UPDATE_MS
    ? updated
    : undefined;
}

function getEffectiveDate({ data: { date, updated } }: PostEntry): Date {
  return getSignificantUpdate(date, updated) ?? date;
}

async function getPostListing(section: PostSection) {
  return (await getPublicPosts(section)).sort(
    (a, b) => getEffectiveDate(b).getTime() - getEffectiveDate(a).getTime(),
  );
}

export function getArchivedPosts() {
  return getPostListing(ARCHIVE_PATH);
}

export function getArchivePage(posts: PostEntry[], currentPage: number) {
  const start = (currentPage - 1) * ARCHIVE_POSTS_PER_PAGE;
  return {
    currentPage,
    totalPages: Math.ceil(posts.length / ARCHIVE_POSTS_PER_PAGE),
    posts: posts.slice(start, start + ARCHIVE_POSTS_PER_PAGE),
  };
}

export interface PostSearchIndex {
  allPosts: {
    href: string;
    title: string;
    description?: string;
    keywords: string[];
    date: string;
    updated?: string;
    hasSignificantUpdate: boolean;
  }[];
  allTags: string[];
}

export async function getPostSearchIndex(): Promise<PostSearchIndex> {
  const posts = await getPostListing(POSTS_PATH);
  return {
    allPosts: posts.map((post) => {
      const { title, description, keywords, date, updated } = post.data;
      return {
        href: getPostPath(post),
        title,
        description,
        keywords,
        date: date.toISOString(),
        updated: updated?.toISOString(),
        hasSignificantUpdate: !!getSignificantUpdate(date, updated),
      };
    }),
    allTags: [...new Set(posts.flatMap((post) => post.data.keywords))].sort(),
  };
}

export function getReadingTime(content = ""): number {
  const wordsPerMinute = 200;
  return Math.max(1, Math.ceil(content.split(/\s+/g).length / wordsPerMinute));
}
