import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor, type Saved } from "../verify/agent.ts";
import { springPlan } from "../verify/samples.ts";
import { APP, options } from "./options.ts";

const app = createApp({ ...options, identify: async () => ({ ok: true, author: "bob@example.com" }) });

const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

const send = (method: string, path: string, body?: BodyInit) =>
  app.fetch(
    new Request(`${APP}/api/${path}`, {
      method,
      headers: { "content-type": typeof body === "string" ? "application/json" : "application/octet-stream" },
      ...(body === undefined ? {} : { body }),
    }),
  );

const write = async (id: string, was: string, now: string) =>
  (await send("PUT", `artifacts/${id}/doc`, JSON.stringify({ was, now }))).json<{ saved: boolean; latest: Saved }>();

const textOf = async (id: string, path = "doc.md") => {
  const { files } = await alice.call<{ files: Array<{ path: string; text?: string }> }>("read_artifact", {
    id,
    paths: [path],
  });
  return files.find((file) => file.path === path)?.text;
};

const open = async (id: string, path = "", isPublic = false) => {
  const { contentUrl, publicLink } = await (
    await send("GET", `artifacts/${id}`)
  ).json<{ contentUrl: string; publicLink: string }>();
  return app.fetch(new Request((isPublic ? publicLink : contentUrl) + path));
};

test("a doc shows its Markdown as a page and never runs what's in it", async () => {
  const doc = await alice.create("Spring <plan>", {
    "doc.md": `Hello **there**

- [x] done

<script>alert(1)</script>

[bad](javascript:alert(1)) <img src=x onerror=alert(1)>`,
  });
  const html = await (await open(doc.id)).text();
  expect(html).toContain('<h1 class="title">Spring &lt;plan></h1>');
  expect(html).toContain("<p>Hello <strong>there</strong></p>");
  expect(html).toContain('<script defer src="/doc.js"></script>');
  expect(html.match(/<script/g)).toHaveLength(2);
  expect(html).not.toMatch(/href="javascript|<img/);
});

test("people with a public link read a doc and get nothing to edit it with", async () => {
  const { id } = await alice.create("Spring plan", springPlan);
  await send("PUT", `artifacts/${id}/public`, JSON.stringify({ isPublic: true }));
  const html = await (await open(id, "", true)).text();
  expect(html).toContain("Call last year");
  expect(html).not.toContain("<script");
  expect((await open(id, "doc.md", true)).status).toBe(404);
  expect((await open(id, "doc.md")).status).toBe(200);
});

test("saving a doc says what's wrong with it", async () => {
  expect((await alice.create("Fine", springPlan)).problems).toEqual([]);
  const { problems } = await alice.create("Plan", {
    "doc.md": "# Plan\n\n![Roof](roof.png) and <b>this</b>\n\n<details>More</details>\n",
  });
  expect(problems).toEqual([
    "doc.md starts with a big heading, but the title is already shown on top. Take the heading out.",
    "doc.md has something people see as code: <b> Write it in plain Markdown.",
    "doc.md has something people see as code: </b> Write it in plain Markdown.",
    "doc.md has something people see as code: <details>More</details> Write it in plain Markdown.",
    "doc.md uses roof.png, which isn't saved in this artifact.",
  ]);
});

test("someone starts a doc, writes in it and adds a picture", async () => {
  const { id, title, createdBy } = await (await send("POST", "docs")).json<Saved & { title: string }>();
  expect([title, createdBy]).toEqual(["Untitled", "bob@example.com"]);
  expect((await write(id, "", "Hello\n")).saved).toBe(true);
  expect(await textOf(id)).toBe("Hello\n");

  const added = await send(
    "POST",
    `artifacts/${id}/pictures/${encodeURIComponent("The roof!.PNG")}`,
    new Uint8Array([1, 2]),
  );
  const { path } = await added.json<{ path: string }>();
  expect(path).toMatch(/^images\/the-roof-[0-9a-f]{8}\.png$/);
  expect(new Uint8Array(await (await open(id, path)).arrayBuffer())).toEqual(new Uint8Array([1, 2]));
  expect((await send("POST", `artifacts/${id}/pictures/page.html`, new Uint8Array([1]))).status).toBe(400);
});

test("a save never lands on words someone else has changed", async () => {
  const { id } = await alice.create("Plan", { "doc.md": "One\n" });
  expect(await write(id, "Zero\n", "Mine\n")).toMatchObject({
    saved: false,
    latest: { updatedBy: "alice@example.com" },
  });
  expect(await textOf(id)).toBe("One\n");
  const both = await Promise.all([write(id, "One\n", "Mine\n"), write(id, "One\n", "Yours\n")]);
  expect(both.map(({ saved }) => saved).toSorted()).toEqual([false, true]);
  const page = await alice.create("Page", { "index.html": "<p>x</p>" });
  expect((await write(page.id, "", "x")).saved).toBe(false);
});

test("a doc's links only open safe addresses", async () => {
  const { id } = await alice.create("Links", {
    "doc.md":
      "[a](&#1;javascript:x) [b](JaVaScRiPt:x) [c](data:text/html,x) [d](https://a.example/?q=b:c) [e](notes.pdf)\n",
  });
  const html = await (await open(id)).text();
  expect([...html.matchAll(/ href="([^"]*)">/g)].slice(1).map(([, href]) => href)).toEqual([
    "",
    "",
    "",
    "https://a.example/?q=b:c",
    "notes.pdf",
  ]);
});

test("an agent told no is told what to do instead", async () => {
  const { id } = await alice.create("Plan", { "doc.md": "Hi\n" });
  const edits = [{ find: "Hi", replace: "Hello" }];
  expect(await alice.refusal("edit_artifact", { id, path: "index.html", edits })).toContain("change doc.md instead");
  expect(await alice.refusal("update_artifact", { id, basedOn: 99, title: "New" })).toContain("there is no save 99");
  expect(await alice.refusal("create_artifact", { title: "  ", files: [] })).toContain("The title needs between 1");
});

test("an agent changes a few words, all of them or none", async () => {
  const { id, save } = await alice.create("Plan", { "doc.md": "Call Sam. Call Kim.\n\nCosts $1.\n" });
  const edit = (...edits: ReadonlyArray<readonly [find: string, replace: string]>) => ({
    id,
    path: "doc.md",
    edits: edits.map(([find, replace]) => ({ find, replace })),
  });
  expect(await alice.refusal("edit_artifact", edit(["Costs", "Is"], ["Call", "Phone"]))).toContain(
    'doc.md has "Call" 2 times',
  );
  expect(await alice.refusal("edit_artifact", edit(["Costs", "Is"], ["Pay", "x"]))).toContain('doesn\'t have "Pay"');
  expect(await textOf(id)).toBe("Call Sam. Call Kim.\n\nCosts $1.\n");

  expect(await alice.refusal("edit_artifact", edit(["l", "x"]))).toContain('"l" 4 times');
  const banana = await alice.create("Fruit", { "doc.md": "banana\n" });
  expect(await alice.refusal("edit_artifact", { ...edit(["ana", "x"]), id: banana.id })).toContain('"ana" 2 times');

  const [first] = await Promise.all([
    alice.call<Saved>("edit_artifact", edit(["$1", "$& and $2"], ["Call Kim", "Phone Kim"])),
    alice.call<Saved>("edit_artifact", edit(["Call Sam", "Phone Sam"])),
  ]);
  expect(await textOf(id)).toBe("Phone Sam. Phone Kim.\n\nCosts $& and $2.\n");
  expect(first.save).toBeGreaterThan(save);
  expect(await alice.refusal("edit_artifact", { ...edit(["a", "b"]), path: "nope.md" })).toContain("no nope.md");
});
