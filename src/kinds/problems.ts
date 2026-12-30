import { ENTRY_PATH } from "../artifacts/main-file.ts";
import { mayLoad, type OUTSIDE } from "../outside.ts";

type Saved = Pick<ReadonlySet<string>, "has">;

type Use = "link" | keyof typeof OUTSIDE;

const USES: ReadonlyArray<readonly [selector: string, attribute: string, use: Use]> = [
  ["script[src]", "src", "script"],
  ['link[rel~="stylesheet"][href]', "href", "style"],
  ['link[rel~="icon"][href]', "href", "media"],
  ["img[src]", "src", "media"],
  ["source[src]", "src", "media"],
  ["video[src]", "src", "media"],
  ["audio[src]", "src", "media"],
  ["iframe[src]", "src", "media"],
  ["a[href]", "href", "link"],
];

const FOLDER = "https://page.invalid/a/b/";

const problemWith = (page: string, address: string, use: Use, saved: Saved, openedAt: string) => {
  if (!URL.canParse(address, FOLDER + openedAt)) return `${page} uses ${address}, which isn't a working address.`;
  const url = new URL(address, FOLDER + openedAt);
  if (!/^https?:$/.test(url.protocol)) return undefined;
  if (url.origin !== new URL(FOLDER).origin) {
    if (use === "link" || mayLoad(use, url.href)) return undefined;
    return `${page} loads ${address}, but pages can't load that from outside. Save it as a file in this artifact.`;
  }
  if (!url.href.startsWith(FOLDER)) {
    return `${page} uses ${address}, which points outside this artifact. Use a relative path such as css/site.css.`;
  }
  const path = decodeURIComponent(url.pathname.slice(new URL(FOLDER).pathname.length)) || ENTRY_PATH;
  return saved.has(path) ? undefined : `${page} uses ${path}, which isn't saved in this artifact.`;
};

export const problemsIn = async (page: string, html: Response, saved: Saved, openedAt = page) => {
  const problems = new Set<string>();
  const rewriter = USES.reduce(
    (scan, [selector, attribute, use]) =>
      scan.on(selector, {
        element: (element) => {
          const address = (element.getAttribute(attribute) ?? "").replaceAll("&amp;", "&").trim();
          const problem = address === "" ? undefined : problemWith(page, address, use, saved, openedAt);
          if (problem !== undefined) problems.add(problem);
        },
      }),
    new HTMLRewriter(),
  );
  await rewriter.transform(html).arrayBuffer();
  return [...problems];
};
