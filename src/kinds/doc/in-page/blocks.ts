import type { ChainedCommands, Editor } from "@tiptap/core";

export interface Block {
  readonly label: string;
  readonly words: string;
  readonly face: string;
  readonly put: (chain: ChainedCommands) => ChainedCommands;
  readonly isOn?: (editor: Editor) => boolean;
}

const dots = "M6 4h8M6 8h8M6 12h8";

export const STYLES: ReadonlyArray<Block> = [
  {
    label: "Text",
    words: "paragraph plain",
    face: "M3 4h10M3 8h10M3 12h6",
    put: (chain) => chain.clearNodes(),
  },
  {
    label: "Heading",
    words: "title section h2",
    face: "M4 3v10M12 3v10M4 8h8",
    put: (chain) => chain.clearNodes().setHeading({ level: 2 }),
    isOn: (editor) => editor.isActive("heading", { level: 1 }) || editor.isActive("heading", { level: 2 }),
  },
  {
    label: "Subheading",
    words: "small h3",
    face: "M5 5v8M11 5v8M5 9h6",
    put: (chain) => chain.clearNodes().setHeading({ level: 3 }),
    isOn: (editor) => editor.isActive("heading"),
  },
  {
    label: "Quote",
    words: "blockquote",
    face: "M3 3v10M6 5h7M6 8h7M6 11h4",
    put: (chain) => chain.clearNodes().setBlockquote(),
    isOn: (editor) => editor.isActive("blockquote"),
  },
  {
    label: "Code",
    words: "pre block",
    face: "M6 4 2 8l4 4M10 4l4 4-4 4",
    put: (chain) => chain.clearNodes().setCodeBlock(),
    isOn: (editor) => editor.isActive("codeBlock"),
  },
];

export const LISTS: ReadonlyArray<Block> = [
  {
    label: "Bulleted list",
    words: "bullets unordered",
    face: `${dots}M2 4h1M2 8h1M2 12h1`,
    put: (chain) => chain.toggleBulletList(),
    isOn: (editor) => editor.isActive("bulletList"),
  },
  {
    label: "Numbered list",
    words: "ordered steps",
    face: `${dots}M2 2.5h1v3M1.5 10.5h2l-2 3h2`,
    put: (chain) => chain.toggleOrderedList(),
    isOn: (editor) => editor.isActive("orderedList"),
  },
  {
    label: "Checklist",
    words: "todo tasks checkbox",
    face: "M2 3h4v4H2zM2 11l1.5 1.5L6 10M9 5h5M9 11.5h5",
    put: (chain) => chain.toggleTaskList(),
    isOn: (editor) => editor.isActive("taskList"),
  },
];

export const TABLE: Block = {
  label: "Table",
  words: "grid rows columns",
  face: "M2 3h12v10H2zM2 7h12M7 3v10",
  put: (chain) => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
};

export const DIVIDER: Block = {
  label: "Divider",
  words: "line rule separator",
  face: "M2 8h12",
  put: (chain) => chain.setHorizontalRule(),
};

export const PICTURE_FACE = "M2 3h12v10H2zM2 11l3.5-3.5L9 11l2-2 3 3M10.5 6h.5";
