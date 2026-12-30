import type { JSONContent } from "@tiptap/core";
import { renderToHTMLString } from "@tiptap/static-renderer/pm/html-string";
import { escapeHtml } from "../kind.ts";
import { EXTENSIONS } from "./text/schema.ts";

export const textAsHtml = (content: ReadonlyArray<JSONContent>) =>
  content.length === 0
    ? ""
    : renderToHTMLString({ extensions: EXTENSIONS, content: { type: "doc", content: [...content] } });

interface DocPage {
  readonly title: string;
  readonly look: string;
  readonly path: string;
  readonly html: string;
}

export const docPage = ({ title, look, path, html }: DocPage) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${look}">
</head>
<body>
<h1 class="title">${escapeHtml(title)}</h1>
<main>
<article class="text" data-artifax-file="${path}">${html}</article>
</main>
</body>
</html>
`;
