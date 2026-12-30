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
const docs = fc
  .array(block, { maxLength: 3 })
  .map((content) => docOf(content.map((json) => SCHEMA.nodeFromJSON(json))));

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

test("a merge keeps both sides, whichever order it runs in", async () => {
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
