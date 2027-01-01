import { escapeHtml } from "../kind.ts";
import type { Brand, ColorRole, FontRole } from "./model.ts";
import { colorName, fontName } from "./style.ts";

const ROLE_LABELS: Record<ColorRole | FontRole, string> = {
  background: "Background",
  text: "Text",
  accent: "Accent",
  heading: "Headings",
  body: "Body",
};

const roleTag = (role: ColorRole | FontRole | undefined) =>
  role === undefined ? "" : ` <span class="role">${ROLE_LABELS[role]}</span>`;

interface PageParts {
  readonly title: string;
  readonly look: string;
  readonly head?: string;
  readonly body: string;
}

const wholePage = ({ title, look, head = "", body }: PageParts) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${look}">${head}
</head>
<body>
${body}
</body>
</html>
`;

const optional = (text: string | undefined, tag = "p") =>
  text === undefined || text === "" ? "" : `<${tag}>${escapeHtml(text)}</${tag}>`;

const section = (id: string, heading: string, content: ReadonlyArray<string>, holder = "div") =>
  content.length === 0
    ? ""
    : `<section id="${id}">\n<h2>${heading}</h2>\n<${holder} class="${id}">\n${content.join("\n")}\n</${holder}>\n</section>`;

const idOf = (variable: string) => variable.slice(2);

const lines = (all: ReadonlyArray<string> = []) => all.map((line) => `<li>${escapeHtml(line)}</li>`);

interface BrandPage {
  readonly title: string;
  readonly brand: Brand;
  readonly look: string;
  readonly style: string;
  readonly script: string;
}

export const brandPage = ({ title, brand, look, style, script }: BrandPage) => {
  const { about, colors, fonts = [], logos = [], voice, rules } = brand;
  const behind = (on: string | undefined) => {
    const color = colors.find(({ name }) => name === on);
    return color === undefined ? "" : ` style="background: ${escapeHtml(color.value)}"`;
  };
  const [main] = logos;
  const first =
    main === undefined
      ? ""
      : `<div class="first"${behind(main.on)}><img src="${escapeHtml(main.file)}" alt="${escapeHtml(main.name)}"></div>`;
  const body = [
    `<header>\n${first}\n<h1>${escapeHtml(title)}</h1>\n${optional(about)}\n</header>`,
    section(
      "colors",
      "Colors",
      colors.map(
        ({ name, value, role, use }) => `<div class="color" id="${idOf(colorName(name))}">
<div class="swatch" style="background: ${escapeHtml(value)}"></div>
<h3>${escapeHtml(name)}${roleTag(role)}</h3>
<button type="button" data-copy="${escapeHtml(value)}" aria-label="Copy ${escapeHtml(value)}">${escapeHtml(value)}</button>
${optional(use)}
</div>`,
      ),
    ),
    section(
      "fonts",
      "Fonts",
      fonts.map(
        ({ name, role, use, weights, files }) => `<div class="font" id="${idOf(fontName(name))}">
<h3 style="font-family: var(${fontName(name)})">${escapeHtml(name)}${roleTag(role)}</h3>
<div class="letters" style="font-family: var(${fontName(name)})">${(
          weights ??
          files?.map(({ weight = 400 }) => weight) ?? [400, 700]
        )
          .map((weight) => `<span style="font-weight: ${weight}">AaBbCc 0123 <small>${weight}</small></span>`)
          .join("")}</div>
${optional(use)}
</div>`,
      ),
    ),
    section(
      "logos",
      "Logos",
      logos.map(
        ({ name, file, use, on }) => `<figure>
<div class="logo"${behind(on)}><img src="${escapeHtml(file)}" alt=""></div>
<figcaption><h3>${escapeHtml(name)}</h3>${optional(use)}<a href="${escapeHtml(file)}" target="_blank" rel="noopener">Open the file</a></figcaption>
</figure>`,
      ),
    ),
    section("voice", "Voice", lines(voice), "ul"),
    section("rules", "Rules", lines(rules), "ul"),
    `<output class="copied" aria-live="polite"></output>\n<script src="${script}"></script>`,
  ];
  return wholePage({
    title,
    look,
    head: `\n<link rel="stylesheet" href="${style}" media="print" onload="this.media='all'">`,
    body: body.filter(Boolean).join("\n"),
  });
};

export const emptyBrandPage = ({ title, look }: Pick<BrandPage, "title" | "look">) =>
  wholePage({
    title,
    look,
    body: '<p class="empty">This brand kit can\'t be shown yet. Ask your agent to fix brand.json.</p>',
  });
