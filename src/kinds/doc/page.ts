import { escapeHtml } from "../kind.ts";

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
