import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor, type Saved } from "../verify/agent.ts";
import { eavesdrop, homePages, pitch, springPlan } from "../verify/samples.ts";
import { APP, options } from "./options.ts";

const app = createApp(options);

const as = (author: string) =>
  agentFor({ url: APP, fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), author) });

const alice = as("alice@example.com");
const joe = as("agent:joe");

type Found = Saved & { readonly title: string; readonly excerpt?: string };

const search = async (words: string, limit?: number) =>
  (await joe.call<{ artifacts: ReadonlyArray<Found> }>("search_artifacts", { words, ...(limit && { limit }) }))
    .artifacts;

const titles = async (words: string) => (await search(words)).map(({ title }) => title);

test("every kind is found by the words people read in it, and never by its code", async () => {
  await alice.create("A page", {
    "index.html": `<!doctype html><title>Tabname</title><p>Clean <b>dor</b>mers</p>
      <style>.cssword{}</style><script>let scriptword</script><p>first</p><p>second</p><template>templateword</template>
      <a href="hrefword.html">R&eacute;sum&eacute;</a>`,
    "more.html": "<p>Skylights</p>",
    "data.json": '{"jsonword":1}',
  });
  await alice.create("A deck", { ...pitch, "slides/spare.html": "<p>unlistedword</p>" });
  await alice.create("A kit", eavesdrop);
  await alice.create("A board", homePages);
  await alice.create("A doc", springPlan);

  expect(await titles("dormers")).toEqual(["A page"]);
  expect(await titles("skylights")).toEqual(["A page"]);
  expect(await titles("resume")).toEqual(["A page"]);
  expect(await titles("firstsecond")).toEqual([]);
  expect(await titles("spring rush")).toEqual(["A deck"]);
  expect(await titles("neighbor salesperson")).toEqual(["A kit"]);
  expect(await titles("downspouts")).toEqual(["A board"]);
  expect(await titles("two directions")).toEqual(["A board"]);
  expect(await titles("steeper ladders")).toEqual(["A doc"]);
  for (const code of ["cssword", "scriptword", "templateword", "hrefword", "jsonword", "unlistedword", "clamp"]) {
    expect(await titles(code)).toEqual([]);
  }
});

test("a match says where the words are, in plain text", async () => {
  await alice.create("Harbor notes", {
    "doc.md": `${"Nothing here. ".repeat(60)}\n\nThe **lighthouse** opens at [nine](https://example.com).\n`,
  });
  const [found] = await search("lighthouse");
  expect(found?.excerpt).toContain("The lighthouse opens at nine.");
  expect(found?.excerpt?.length).toBeLessThan(250);
  const [byTitle] = await search("harbor");
  expect(byTitle).toMatchObject({ title: "Harbor notes" });
  expect(byTitle).not.toHaveProperty("excerpt");
});

test("the excerpt shows the part with the most of the words, even past accents and other alphabets", async () => {
  const far = "Nothing here. ".repeat(30);
  await alice.create("Café guide", {
    "doc.md": `Cafe hours. ${far} The crème brûlée at the cafe\u0301 is ÎLE style. ${far} 東京の会議 ${far}\n`,
  });
  expect((await search("brulee cafe"))[0]?.excerpt).toContain("crème brûlée at the café is ÎLE");
  expect((await search("ile"))[0]?.excerpt).toContain("ÎLE");
  expect((await search("東京"))[0]?.excerpt).toContain("東京の会議");
});

test("a very long doc with the word all over it is still quick to find", async () => {
  await alice.create("Long", { "index.html": `<p>${"zebra zebu zest ".repeat(60_000)}</p>` });
  await search("zebra");
  const started = performance.now();
  expect((await search("ze"))[0]?.excerpt).toContain("zebra zebu");
  expect(performance.now() - started).toBeLessThan(2_000);
});

test("a title counts for more than the text, and every word has to be there", async () => {
  await alice.create("Weekly notes", { "doc.md": "The orchard is fine. The orchard is fine.\n" });
  await alice.create("Orchard plan", { "doc.md": "Prune in March.\n" });
  expect(await titles("orch")).toEqual(["Orchard plan", "Weekly notes"]);
  expect(await titles("orchard prune")).toEqual(["Orchard plan"]);
  expect(await search("orchard", 1)).toHaveLength(1);
});

test.each([
  '"',
  '"unclosed',
  "a AND",
  "NOT",
  "title:x",
  "(",
  "*",
  "a*b",
  "^x",
  "-",
  "  ",
  "\0",
  "{a b}: c",
  "NEAR(a b)",
])("searching for %j is just words, never an error", async (words) =>
  expect(await search(words)).toBeInstanceOf(Array),
);

test("symbols around words don't get in the way", async () => {
  await alice.create("Prices", { "doc.md": 'We don\'t charge for "co-op" roofs & sheds.\n' });
  for (const words of ["don't", '"co-op"', "roofs & sheds", "don't (sheds)"]) {
    expect(await titles(words)).toContain("Prices");
  }
});

test("search follows every change right away", async () => {
  const draft = await alice.create("Kiosk", { "doc.md": "Order granite.\n" });
  expect(await titles("granite")).toEqual(["Kiosk"]);
  await joe.call("edit_artifact", { id: draft.id, path: "doc.md", edits: [{ find: "granite", replace: "marble" }] });
  expect([await titles("granite"), await titles("marble")]).toEqual([[], ["Kiosk"]]);
  await app.fetch(
    new Request(`${APP}/api/artifacts/${draft.id}/title`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: '{"title":"Pavilion"}',
    }),
  );
  expect([await titles("kiosk"), await titles("pavilion")]).toEqual([[], ["Pavilion"]]);
  const copy = await alice.call<Saved>("copy_artifact", { id: draft.id, title: "Gazebo" });
  expect((await titles("marble")).toSorted()).toEqual(["Gazebo", "Pavilion"]);
  await alice.remove(draft);
  expect((await search("marble")).map(({ id }) => id)).toEqual([copy.id]);
});

test("the screen gets the same matches, with the words marked", async () => {
  await alice.create("Attic", { "doc.md": "Check the insulation first.\n" });
  const response = await app.fetch(new Request(`${APP}/api/search?words=insul`));
  expect(await response.json()).toMatchObject({
    found: [
      {
        artifact: { title: "Attic" },
        excerpt: [
          { text: "Check the ", isMatch: false },
          { text: "insulation", isMatch: true },
          { text: " first.", isMatch: false },
        ],
      },
    ],
    isComplete: true,
  });
});

test("anyone pins for everyone, and pinning isn't a change to the artifact", async () => {
  const plan = await alice.create("Pinned plan", { "doc.md": "x\n" });
  const pinned = await joe.call("pin_artifact", { id: plan.id, pinned: true });
  expect(pinned).toMatchObject({ pinned: true, save: 1, updatedBy: "alice@example.com" });
  const { artifacts } = await alice.call<{ artifacts: Array<Saved & { pinned: boolean }> }>("list_artifacts");
  expect(artifacts.filter((artifact) => artifact.pinned).map(({ id }) => id)).toEqual([plan.id]);
  expect(await alice.call("copy_artifact", { id: plan.id, title: "Copy" })).toMatchObject({ pinned: false });
  const unpin = await app.fetch(
    new Request(`${APP}/api/artifacts/${plan.id}/pinned`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: '{"isPinned":false}',
    }),
  );
  expect(await unpin.json()).toMatchObject({ pinnedAt: null });
  expect(await joe.refusal("pin_artifact", { id: "missing", pinned: true })).toContain("no artifact missing");
});
