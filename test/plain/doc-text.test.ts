import type { Node } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { bringIn } from "../../src/kinds/doc/text/bring-in.ts";
import { contentOf, nodesIn, recognize, saysTheSame, writeDoc } from "../../src/kinds/doc/text/doc.ts";
import { merge } from "../../src/kinds/doc/text/merge.ts";
import { SCHEMA } from "../../src/kinds/doc/text/schema.ts";

const RANDOM_DOCS = 60;
const SLOW = { timeout: 60_000 };

const docOf = (nodes: ReadonlyArray<Node>) =>
  SCHEMA.nodes["doc"]!.createChecked(null, nodes.length === 0 ? [SCHEMA.nodes["paragraph"]!.create()] : [...nodes]);

const opened = (text: string) => {
  const doc = docOf(nodesIn(text));
  return { doc, known: recognize(text, doc) };
};

const MESSY = `Written by an agent,
over two lines.

* starred
* list with [a link](https://example.com "Title")


Heading below
-------------
| Left | Right |
|:--|--:|
| **a** \`x\` | 1 \\| 2<br>3 |

1) one
2) two

   - [ ] nested
   - [X] done

~~~js run
const a = 1;

~~~
<details>
<summary>More</summary>
</details>

A note[^1] and <b>tags</b> and [ref][home].

[^1]: The note.

[home]: https://example.com

    indented code

***
Last line, no newline`;

test("opening and saving a doc changes nothing", () => {
  const { doc, known } = opened(MESSY);
  expect(writeDoc(doc, known).text).toBe(MESSY);
});

test("changing one paragraph leaves every other letter alone", () => {
  const { doc, known } = opened(MESSY);
  const { tr } = EditorState.create({ doc });
  let at = 0;
  doc.descendants((node, position) => {
    if (node.isText && node.text?.startsWith("A note") === true) at = position;
  });
  tr.insertText("One", at, at + 1);
  const changed = writeDoc(tr.doc, known);
  expect(changed.text).toBe(MESSY.replace("A note", "One note"));
  expect(writeDoc(tr.doc, changed.known).text).toBe(changed.text);
});

test.each([
  ["old Mac line endings", "First\r\rSecond\r\rThird", "First\r\rThird"],
  ["Windows line endings", "First\r\n\r\nSecond\r\n\r\nThird\r\n", "First\r\n\r\nThird\r\n"],
  ["a space someone wrote as a code", "&nbsp;\n\nSecond\n\n&nbsp;\n\nLast", "&nbsp;\n\n&nbsp;\n\nLast"],
  ["words that would slip into a list", "Intro\n\n1. one\n\nSecond\n\n   Outside\n", "Intro\n\n1. one\n\nOutside\n"],
  ["two lists that would become one", "* a\n\nSecond\n\n* b\n\n__End__\n", "- a\n\n* b\n\n__End__\n"],
])("taking out a paragraph keeps the rest: %s", (_, source, expected) => {
  const { doc, known } = opened(source);
  expect(writeDoc(doc, known).text).toBe(source);
  const rest = doc.children.filter((node) => node.textContent !== "Second");
  const { text: left } = writeDoc(docOf(rest), known);
  expect(saysTheSame(left, rest)).toBe(true);
  expect(left.replaceAll("\n\n", known.pieces[0]!.after)).toBe(expected);
});

test("a long run of lists is saved without a wait", () => {
  const { doc, known } = opened(
    Array.from({ length: 4_000 }, (_, at) => `${at % 2 === 0 ? "-" : "+"} ${at}`).join("\n"),
  );
  const start = performance.now();
  writeDoc(doc, known);
  expect(performance.now() - start).toBeLessThan(300);
});

const WORDS = ["word", "a", "*", "_", "snake_case", "#", "1.", "-", "+", ">", "|", "`", "[x]", "(y)", "!", "~~", "\\ "];
const MORE = [
  "<b>",
  "&amp;",
  "&",
  " https://a.example ",
  " www.a.example ",
  " sam@example.com ",
  "http://",
  ":",
  "==",
  "---",
  "é",
  "\u00a0",
  "😀",
];
const text = fc
  .array(fc.constantFrom(...WORDS, ...MORE), { minLength: 1, maxLength: 5 })
  .chain((words) => fc.constantFrom(" ", "").map((space) => words.join(space)));
const marks = fc
  .subarray(["bold", "italic", "strike", "code", "link"])
  .map((names) =>
    names.map((type) => (type === "link" ? { type, attrs: { href: "https://example.com/a_(b)" } } : { type })),
  );
const words = fc.record({ type: fc.constant("text"), text, marks });
const piece = fc.oneof(
  { weight: 8, arbitrary: words },
  { weight: 1, arbitrary: fc.constant({ type: "hardBreak" }) },
  { weight: 1, arbitrary: fc.constant({ type: "image", attrs: { src: "images/a b.png", alt: "A [b]" } }) },
);
const line = fc.array(piece, { maxLength: 4 });
const paragraph = line.map((content) => ({ type: "paragraph", content }));
const code = fc.record({
  type: fc.constant("codeBlock"),
  attrs: fc.constantFrom({ language: null }, { language: "js" }),
  content: text.map((value) => [{ type: "text", text: `${value}\n\n  ${value}` }]),
});
const leaf = fc.oneof(
  { weight: 4, arbitrary: paragraph },
  fc.record({ type: fc.constant("heading"), attrs: fc.constantFrom({ level: 1 }, { level: 3 }), content: line }),
  code,
  fc.constant({ type: "horizontalRule" }),
);
const { block } = fc.letrec<{ block: object }>((tie) => {
  const items = (type: string, attrs: object) =>
    fc.array(
      fc.tuple(paragraph, fc.array(tie("block"), { maxLength: 2 })).map(([first, rest]) => ({
        type,
        attrs,
        content: [first, ...rest],
      })),
      { minLength: 1, maxLength: 3 },
    );
  const cells = (type: string) =>
    fc.array(paragraph, { minLength: 2, maxLength: 2 }).map((all) => ({
      type: "tableRow",
      content: all.map((content) => ({ type, content: [content] })),
    }));
  return {
    block: fc.oneof(
      { maxDepth: 2, depthIdentifier: "block" },
      { weight: 5, arbitrary: leaf },
      items("listItem", {}).map((content) => ({ type: "bulletList", content })),
      items("listItem", {}).map((content) => ({ type: "orderedList", attrs: { start: 3 }, content })),
      items("taskItem", { checked: true }).map((content) => ({ type: "taskList", content })),
      fc.array(tie("block"), { minLength: 1, maxLength: 2 }).map((content) => ({ type: "blockquote", content })),
      fc.tuple(cells("tableHeader"), cells("tableCell")).map((content) => ({ type: "table", content })),
    ),
  };
});
const looksLikeAnEmptyTask = (node: Node): boolean =>
  (node.type.name === "listItem" && node.firstChild?.textContent.trim() === "[x]") ||
  node.children.some(looksLikeAnEmptyTask);
const docs = fc
  .array(block, { maxLength: 3 })
  .map((content) => docOf(content.map((json) => SCHEMA.nodeFromJSON(json))))
  .filter((doc) => !looksLikeAnEmptyTask(doc));

test("an underscore beside struck words stays an underscore", () => {
  const words = (value: string, ...names: ReadonlyArray<string>) => ({
    type: "text",
    text: value,
    marks: names.map((type) => (type === "link" ? { type, attrs: { href: "https://example.com" } } : { type })),
  });
  const struck = words("word", "strike", "link");
  const slanted = words("word", "bold", "italic", "link");
  for (const beside of ["😀_é>", "é_é>", "x_é>"]) {
    for (const content of [
      [struck, words(beside), slanted],
      [slanted, words([...beside].toReversed().join("")), struck],
    ]) {
      const doc = docOf([SCHEMA.nodeFromJSON({ type: "paragraph", content })]);
      expect(saysTheSame(writeDoc(doc).text, contentOf(doc))).toBe(true);
    }
  }
});

test("whatever someone writes reads back the same", SLOW, async () => {
  await fc.assert(
    fc.property(docs, (doc) => {
      const written = writeDoc(doc).text;
      const again = docOf(nodesIn(written));
      expect(saysTheSame(written, contentOf(doc))).toBe(true);
      expect(writeDoc(again).text).toBe(written);
    }),
    { numRuns: RANDOM_DOCS },
  );
});

test("bringing in someone's change moves nothing else and keeps what's half typed", SLOW, async () => {
  await fc.assert(
    fc.property(docs, docs, (doc, other) => {
      const text = writeDoc(other).text;
      const state = EditorState.create({ doc });
      const { doc: patched } = state.apply(bringIn(state.tr, nodesIn(text)));
      patched.check();
      expect(saysTheSame(text, contentOf(patched))).toBe(true);
    }),
    { numRuns: RANDOM_DOCS },
  );
  const { doc } = opened("Intro\n\n- [ ] call\n- [ ] book the crew\n\nEnd");
  const typing = EditorState.create({ doc }).tr;
  typing.insertText(" ", 6).insert(8, SCHEMA.nodes["paragraph"]!.create());
  const spot = typing.doc.textBetween(0, typing.doc.content.size, "|").indexOf("the crew");
  let at = 0;
  typing.doc.descendants((node, position) => {
    if (node.text === "book the crew") at = position + 8;
  });
  expect(spot).toBeGreaterThan(0);
  const state = EditorState.create({ doc: typing.doc }).apply(
    EditorState.create({ doc: typing.doc }).tr.setSelection(TextSelection.create(typing.doc, at)),
  );
  const after = state.apply(bringIn(state.tr, nodesIn("Intro\n\n- [x] phone\n- [x] book the crew\n\nEnd\n\nMore")));
  expect(after.selection.$from.parent.textContent).toBe("book the crew");
  expect(after.selection.$from.parentOffset).toBe(8);
  expect(after.doc.child(0).textContent).toBe("Intro ");
  expect(after.doc.child(1).childCount).toBe(0);
  expect(after.doc.lastChild?.textContent).toBe("More");
});

const PLAN = "# Plan\n\nFirst part.\n\n- [ ] call\n- [ ] book\n\nLast part.\n";

test("taking blocks out leaves every other block saying the same", SLOW, async () => {
  await fc.assert(
    fc.property(docs, docs, fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), (one, two, keeps) => {
      const text = `${writeDoc(one).text}\n${writeDoc(two).text}`;
      const { doc, known } = opened(text);
      const rest = contentOf(doc).filter((_, index) => keeps[index] !== false);
      expect(saysTheSame(writeDoc(docOf(rest), known).text, rest)).toBe(true);
    }),
    { numRuns: RANDOM_DOCS },
  );
});

test("changes to different lines are combined", () => {
  const mine = PLAN.replace("First", "Opening").replace("[ ] book", "[x] book");
  const theirs = PLAN.replace("[ ] call", "[x] call").replace("Last part.", "Last part.\n\nAnd more.");
  expect(merge(PLAN, mine, theirs)).toBe(
    "# Plan\n\nOpening part.\n\n- [x] call\n- [x] book\n\nLast part.\n\nAnd more.\n",
  );
  const [a, b] = [`${PLAN}\nMine.\n`, `${PLAN}\nTheirs.\n`];
  expect(merge(PLAN, a, b)).toBe(`${PLAN}\nTheirs.\n\nMine.\n`);
});

test("two changes to one line are never combined by guessing", () => {
  const mine = PLAN.replace("First part.", "My part.").replace("Last", "Final");
  const theirs = PLAN.replace("First part.", "Their part.").replace("call", "phone");
  expect(merge(PLAN, mine, theirs)).toBeUndefined();
  expect(merge(PLAN, mine, theirs, "mine")).toBe("# Plan\n\nMy part.\n\n- [ ] phone\n- [ ] book\n\nFinal part.\n");
  expect(merge(PLAN, mine, theirs, "theirs")).toBe("# Plan\n\nTheir part.\n\n- [ ] phone\n- [ ] book\n\nFinal part.\n");
});

test("a merge keeps every change either side made, once", async () => {
  const change = fc.constantFrom("keep", "mine", "theirs", "drop mine", "drop theirs", "add mine", "add theirs");
  await fc.assert(
    fc.property(fc.array(change, { minLength: 1, maxLength: 12 }), (changes) => {
      const side = (name: "mine" | "theirs") =>
        changes.flatMap((what, at) => [
          ...(what === `add ${name}` ? [`${name} added ${at}`] : []),
          ...(what === `drop ${name}` ? [] : [what === name ? `${name} changed ${at}` : `line ${at}`]),
          `between ${at}`,
        ]);
      const both = changes.flatMap((what, at) => [
        ...(what.startsWith("add") ? [`${what.slice(4)} added ${at}`] : []),
        ...(what.startsWith("drop")
          ? []
          : [what === "mine" || what === "theirs" ? `${what} changed ${at}` : `line ${at}`]),
        `between ${at}`,
      ]);
      const was = changes.flatMap((_, at) => [`line ${at}`, `between ${at}`]);
      expect(merge(was.join("\n"), side("mine").join("\n"), side("theirs").join("\n"))).toBe(both.join("\n"));
    }),
    { numRuns: 1_000 },
  );
});

test("words both sides added are never doubled", () => {
  expect(merge("Start\n", "Start\n\nNew\n\nExtra\n", "Start\n\nNew\n")).toBeUndefined();
  expect(merge("Start\n", "Start\n\nNew\n", "Start\n\nNew\n")).toBe("Start\n\nNew\n");
});

test("words two people add in the same spot stay two paragraphs, and list items stay one list", () => {
  expect(merge("", "Mine\n", "Theirs\n")).toBe("Theirs\n\nMine\n");
  expect(merge("- a\n", "- a\n- mine\n", "- a\n- theirs\n")).toBe("- a\n- theirs\n- mine\n");
});

test("a huge addition is merged", () => {
  const added = "x\n".repeat(150_000);
  expect(merge("one\ntwo", `${added}one\ntwo`, "one\nTWO")).toBe(`${added}one\nTWO`);
});

test("a merge asks for the same reasons whichever side goes first", async () => {
  const lines = fc.array(fc.constantFrom("a", "b", "c", "d", ""), { maxLength: 8 }).map((all) => all.join("\n"));
  await fc.assert(
    fc.property(lines, lines, lines, (was, mine, theirs) => {
      const merged = merge(was, mine, theirs);
      expect(merge(was, was, theirs)).toBe(theirs);
      expect(merge(was, mine, was)).toBe(mine);
      expect(merge(was, mine, mine)).toBe(mine);
      expect(merged === undefined).toBe(merge(was, theirs, mine) === undefined);
      expect(merge(was, mine, theirs, "mine")).toBeDefined();
    }),
    { numRuns: 2_000 },
  );
});
