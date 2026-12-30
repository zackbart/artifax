import { FRAME_SANDBOX } from "../../frame.ts";
import { escapeHtml, isHtml, PAGE_WIDTH, screenHeight, slug } from "../kind.ts";
import { type Board, isVideo, type Item } from "./model.ts";

const PICTURE_WIDTH = 400;

const nameOf = (file: string) => (file.split("/").at(-1) ?? file).replace(/\.[^.]+$/, "");

const addressOf = (file: string) => escapeHtml(file.split("/").map(encodeURIComponent).join("/"));

const show = ({ file, width, height }: Item, name: string) => {
  const address = addressOf(file);
  if (isHtml(file)) {
    const wide = width ?? PAGE_WIDTH;
    const tall = height ?? screenHeight(wide);
    return `<iframe src="${address}" title="${name}" data-artifax-page="${escapeHtml(file)}" data-width="${wide}"${height === undefined ? " data-fit" : ""} sandbox="${FRAME_SANDBOX}" style="width: ${wide}px; height: ${tall}px"></iframe>`;
  }
  const size = `width: ${width ?? PICTURE_WIDTH}px;${height === undefined ? "" : ` height: ${height}px`}`;
  return isVideo(file)
    ? `<video src="${address}" controls preload="metadata" style="${size}"></video>`
    : `<img src="${address}" alt="${name}" draggable="false" style="${size}">`;
};

const paragraph = (text: string | undefined) =>
  text === undefined || text === "" ? "" : `\n<p>${escapeHtml(text)}</p>`;

const idsFor = (items: ReadonlyArray<Item>) => {
  const taken = new Map<string, number>();
  return items.map(({ file, width }) => {
    const id = ["item", slug(nameOf(file)), width].filter(Boolean).join("-");
    const times = (taken.get(id) ?? 0) + 1;
    taken.set(id, times);
    return times === 1 ? id : `${id}-again-${times}`;
  });
};

const figure = (item: Item, id: string) => {
  const name = escapeHtml(item.title ?? nameOf(item.file));
  const size = isHtml(item.file) ? ` <small>${item.width ?? PAGE_WIDTH}</small>` : "";
  return `<figure id="${id}">
<div class="name"><button type="button">${name}${size}</button></div>
<div class="shown">${show(item, name)}</div>${paragraph(item.note)}
</figure>`;
};

interface BoardPage {
  readonly title: string;
  readonly look: string;
  readonly script: string;
  readonly board: Board | undefined;
}

export const boardPage = ({ title, look, script, board }: BoardPage) => {
  const ids = idsFor(board?.rows.flatMap(({ items }) => items) ?? [])[Symbol.iterator]();
  const rows = board?.rows.map(
    ({ title: heading, note, items }) => `<section>
${heading === undefined ? "" : `<h2>${escapeHtml(heading)}</h2>`}${paragraph(note)}
<div class="items">
${items.map((item) => figure(item, ids.next().value ?? "")).join("\n")}
</div>
</section>`,
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${look}">
</head>
<body>
${
  rows === undefined
    ? '<p class="empty">This board can\'t be shown yet. Ask your agent to fix board.json.</p>'
    : `<main>\n${rows.join("\n")}\n</main>\n<script src="${script}"></script>`
}
</body>
</html>
`;
};
