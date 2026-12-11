import rss from "@astrojs/rss";
import { getPostPath, getPublishedPosts } from "@lib/postUtils";
import { remark } from "remark";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { compile } from "@mdx-js/mdx";
import remarkMdx from "remark-mdx";

async function markdownToHtml(content: string): Promise<string> {
  const result = await remark()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process(content);

  return result.toString();
}

async function mdxToHtml(content: string): Promise<string> {
  try {
    await compile(content, {
      remarkPlugins: [remarkGfm, remarkMdx],
    });

    const result = await remark()
      .use(remarkParse)
      .use(remarkMdx)
      .use(remarkGfm)
      .use(() => (tree) => {
        // This plugin removes MDX JSX nodes and import/export nodes, which
        // cannot be rendered directly in an RSS feed.
        const visit = (node: any) => {
          if (node.children) {
            node.children = node.children.filter(
              (child: any) =>
                child.type !== "mdxJsxFlowElement" &&
                child.type !== "mdxJsxTextElement" &&
                child.type !== "mdxjsEsm",
            );
            node.children.forEach(visit);
          }
        };
        visit(tree);
      })
      .use(remarkRehype)
      .use(rehypeStringify)
      .process(content);

    return result.toString();
  } catch {
    // If MDX processing fails, fall back to regular markdown
    return markdownToHtml(content);
  }
}

function resolveFragmentLinks(htmlContent: string, postUrl: string): string {
  // RSS readers need fragment-only footnote links resolved against the post URL.
  return htmlContent.replace(
    /(href|src)=("|')#([^"']*)("|')/g,
    `$1=$2${postUrl}#$3$4`,
  );
}

export async function GET(): Promise<Response> {
  const site = import.meta.env.SITE || "https://notashelf.dev";
  const feedUrl = `${site}/rss.xml`;

  // We get the build date from an environment variable if available for the
  // sake of a truly reproducible build. This helps ensure that we do NOT
  // trick the RSS feed readers into believing the feed was updated each
  // and every single time I re-deploy my site.
  const buildDate = import.meta.env.BUILD_DATE
    ? new Date(import.meta.env.BUILD_DATE)
    : new Date();

  const posts = await getPublishedPosts();

  const postItems = await Promise.all(
    posts.map(async (post) => {
      const isMdx = post.filePath?.endsWith(".mdx") ?? false;

      const postContent = post.body ?? "";
      const postUrl = `${site}${getPostPath(post)}`;
      const htmlContent = isMdx
        ? await mdxToHtml(postContent)
        : await markdownToHtml(postContent);

      return {
        title: post.data.title,
        pubDate: post.data.date,
        description: post.data.description,
        content: resolveFragmentLinks(htmlContent, postUrl),
        link: postUrl,
        categories: post.data.keywords,
      };
    }),
  );

  return rss({
    title: "NotAShelf's Blog",
    description:
      "Personal notes on Linux, Nix, NixOS, System Administration and Programming",
    site: site,
    items: postItems,
    customData: `
      <language>en-us</language>
      <lastBuildDate>${buildDate.toUTCString()}</lastBuildDate>
      <atom:link href="${feedUrl}" rel="self" type="application/rss+xml" />
    `,
    stylesheet: "/rss-styles.xsl",
    trailingSlash: false,
    xmlns: {
      atom: "http://www.w3.org/2005/Atom",
    },
  });
}
