import { env } from "cloudflare:workers";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { ArtifactStore } from "../src/artifacts/store.ts";
import { createApp } from "../src/server/app.ts";
import { docs } from "../src/server/docs.ts";
import { agentFor } from "../verify/agent.ts";
import { eavesdrop, homePages, pitch } from "../verify/samples.ts";
import { APP, options } from "./options.ts";

const app = createApp(options);
const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

interface Item {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
}

const ask = (path: string, init?: RequestInit) =>
  app.hq(new Request(`https://artifax.internal${path}`, init), "bob@example.com");

const items = async (query: string) =>
  (await (await ask(`/hq/artifacts${query}`)).json<{ artifacts: ReadonlyArray<Item> }>()).artifacts;

const start = (body: string) => ask("/hq/docs", { method: "POST", body });

const KEYS = ["createdBy", "id", "kind", "link", "pinned", "public", "title", "updatedAt"];

test("the dashboard gets exactly what was agreed about each artifact, in the order it asked", async () => {
  const deck = await alice.create("Pitch", pitch);
  const kit = await alice.create("Kit", eavesdrop);
  const board = await alice.create("Board", homePages);
  const page = await alice.create("Page", { "index.html": "<p>x</p>" });
  const gone = await alice.create("Gone", { "doc.md": "x" });
  await alice.remove(gone);
  await alice.call("pin_artifact", { id: kit.id, pinned: true });
  await app.fetch(
    new Request(`${APP}/api/artifacts/${deck.id}/public`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: '{"isPublic":true}',
    }),
  );
  const found = await items(`?ids=${[page, gone, deck, kit, board, page].map(({ id }) => id).join(",")}`);
  expect(found.map(({ title, kind }) => [title, kind])).toEqual([
    ["Page", "page"],
    ["Pitch", "slides"],
    ["Kit", "brand kit"],
    ["Board", "design board"],
  ]);
  for (const item of found) expect(Object.keys(item).toSorted()).toEqual(KEYS);
  expect(found[1]).toEqual({
    id: deck.id,
    title: "Pitch",
    kind: "slides",
    link: `${APP}/a/${deck.id}`,
    createdBy: "alice@example.com",
    updatedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
    pinned: false,
    public: true,
  });
  expect(found[2]).toMatchObject({ pinned: true, public: false });
});

test("the dashboard searches, or sees what changed last", async () => {
  await alice.create("Quarry", { "doc.md": "Limestone by the ton.\n" });
  await alice.create("Quarry two", { "doc.md": "More limestone.\n" });
  expect(await items("?q=limestone%20ton")).toMatchObject([{ title: "Quarry", excerpt: "Limestone by the ton." }]);
  expect(await items("?q=limestone&limit=1")).toHaveLength(1);
  expect((await items("?limit=2")).map(({ title }) => title).toSorted()).toEqual(["Quarry", "Quarry two"]);
  expect((await items("?q=&limit=2")).map(({ title }) => title).toSorted()).toEqual(["Quarry", "Quarry two"]);
  expect(await items("?ids=")).toEqual([]);
});

test("a doc started from the dashboard belongs to the caller and opens empty", async () => {
  const { artifact } = await (await start('{"title":" Kickoff notes "}')).json<{ artifact: Item }>();
  expect(artifact).toMatchObject({ title: "Kickoff notes", kind: "doc", createdBy: "bob@example.com" });
  expect(Object.keys(artifact).toSorted()).toEqual(KEYS);
  expect(await alice.call("read_artifact", { id: artifact.id, paths: ["doc.md"] })).toMatchObject({
    files: [{ path: "doc.md", text: "" }],
  });
});

const removeByHand = (id: string) =>
  app.fetch(new Request(`${APP}/api/artifacts/${id}`, { method: "DELETE" })).then(({ status }) => status);

test.each([
  { who: "an agent", id: "retry234retry234", remove: (id: string) => alice.call("delete_artifact", { id }) },
  { who: "a person", id: "retry567retry567", remove: removeByHand },
])("asking again with the same id gives the same doc, and never one $who deleted", async ({ id, remove }) => {
  const body = JSON.stringify({ title: "Minutes", id });
  const same = await Promise.all(Array.from({ length: 5 }, async () => (await start(body)).json()));
  expect(new Set(same.map((each) => JSON.stringify(each))).size).toBe(1);
  expect(same[0]).toMatchObject({ artifact: { id, title: "Minutes", createdBy: "bob@example.com" } });
  expect((await items("?limit=100")).filter(({ title }) => title === "Minutes")).toHaveLength(1);

  const files = [{ path: "doc.md", text: "Agreed." }];
  await alice.call("update_artifact", { id, basedOn: 1, title: "Final minutes", files });
  const [before] = await items(`?ids=${id}`);
  const stored = (await env.FILES.list()).objects.length;
  expect(await (await start(body)).json()).toEqual({ artifact: before });
  expect((await env.FILES.list()).objects).toHaveLength(stored);
  expect(await alice.call("read_artifact", { id, paths: ["doc.md"] })).toMatchObject({
    save: 2,
    title: "Final minutes",
    files: [{ text: "Agreed." }],
  });

  await remove(id);
  const refused = await start(body);
  expect([refused.status, await refused.json()]).toEqual([
    400,
    { message: expect.stringContaining("That one was deleted") },
  ]);
  expect(await items(`?ids=${id}`)).toEqual([]);
});

test("an id that belongs to something else is refused, even when it was taken a moment ago", async () => {
  const page = await alice.create("Marigold", { "index.html": "<p>x</p>" });
  const before = await items(`?ids=${page.id}`);
  const refused = await start(JSON.stringify({ title: "Elm", id: page.id }));
  const message = "That id already belongs to something that isn't a doc, so nothing was made. Start a new one.";
  expect([refused.status, await refused.json()]).toEqual([400, { message }]);

  const takenSinceLooking = Effect.gen(function* () {
    const store = yield* ArtifactStore;
    const late = docs({ ...store, those: () => Effect.succeed([]) });
    return yield* Effect.flip(late.start("bob@example.com", { title: "Elm", id: page.id }));
  });
  const failure = await Effect.runPromise(
    takenSinceLooking.pipe(Effect.provide(ArtifactStore.layer(env.DB, env.FILES))),
  );
  expect(failure).toMatchObject({ _tag: "InvalidSave", message });
  expect(await items(`?ids=${page.id}`)).toEqual(before);
});

test("a request that makes no sense is refused with a reason", async () => {
  const many = Array.from({ length: 101 }, (_, at) => `a${at}`).join(",");
  const refused = await Promise.all([
    ask(`/hq/artifacts?ids=${many}`),
    ask("/hq/artifacts?ids=a&q=b"),
    ask("/hq/artifacts?q=a&limit=0"),
    ask("/hq/artifacts?q=a&limit=101"),
    ask("/hq/artifacts?q=a&limit=ten"),
    start("not json"),
    start("{}"),
    start('{"title":" "}'),
    start('{"title":"Notes","id":"short"}'),
    start('{"title":"Notes","id":"has/slash/has/s/"}'),
  ]);
  for (const response of refused) {
    expect(response.status).toBe(400);
    expect((await response.json<{ message: string }>()).message).not.toBe("");
  }
});
