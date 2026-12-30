import { getSchema, Node } from "@tiptap/core";
import Code from "@tiptap/extension-code";
import Image from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";

const source = { default: "", rendered: false };

const AsWritten = Node.create({
  name: "asWritten",
  group: "block",
  atom: true,
  addAttributes: () => ({ source }),
  renderHTML: ({ node }) => ["pre", { class: "as-written" }, String(node.attrs["source"])],
});

const AsWrittenInline = Node.create({
  name: "asWrittenInline",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ source }),
  renderHTML: ({ node }) => ["code", { class: "as-written" }, String(node.attrs["source"])],
});

const ONE_LINE = "paragraph";

export const EXTENSIONS = [
  StarterKit.configure({
    code: false,
    underline: false,
    link: { openOnClick: false, defaultProtocol: "https" },
  }),
  Code.extend({ excludes: "" }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Table,
  TableRow,
  TableHeader.extend({ content: ONE_LINE }),
  TableCell.extend({ content: ONE_LINE }),
  Image.configure({ inline: true }),
  AsWritten,
  AsWrittenInline,
];

export const SCHEMA = getSchema(EXTENSIONS);
