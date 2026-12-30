import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor } from "../verify/agent.ts";
import { homePages } from "../verify/samples.ts";
import { APP, options } from "./options.ts";

const app = createApp(options);

const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

const send = (path: string, init?: RequestInit) => app.fetch(new Request(APP + path, init as RequestInit<never>));

const open = async (id: string, path = "") => {
  const { contentUrl } = await (await send(`/api/artifacts/${id}`)).json<{ contentUrl: string }>();
  return app.fetch(new Request(contentUrl + path));
};

const boardOf = (rows: unknown, files: Record<string, string> = {}) =>
  alice.create("Board", { "board.json": JSON.stringify({ rows }), ...files });

const framedBy = (response: Response) =>
  /frame-ancestors [^;]+/.exec(response.headers.get("content-security-policy") ?? "")?.[0];

test("a board shows every design at the size it was given", async () => {
  const board = await alice.create("Home <pages>", homePages);
  expect(board.problems).toEqual([]);
  const html = await (await open(board.id)).text();
  expect(html).toContain("<title>Home &lt;pages></title>");
  expect(
    html.match(/<iframe src="home-a\.html"[^>]*style="[^"]*"/g)?.map((frame) => /style.*/.exec(frame)?.[0]),
  ).toEqual(['style="width: 1440px; height: 900px"', 'style="width: 390px; height: 844px"']);
  expect(html.match(/<figure id="[^"]+"/g)).toEqual([
    '<figure id="item-home-a"',
    '<figure id="item-home-b"',
    '<figure id="item-home-a-390"',
    '<figure id="item-home-b-390"',
    '<figure id="item-dark-480"',
  ]);
});

test("an agent reads files artifax makes, as well as the ones it saved", async () => {
  const { id } = await alice.create("Home", homePages);
  const { files } = await alice.call<{ files: Array<{ path: string; text?: string }> }>("read_artifact", {
    id,
    paths: ["index.html"],
  });
  expect(files.find(({ path }) => path === "index.html")?.text).toContain('src="home-a.html"');
});

test("only the designs on a board can be framed by it, and they stay sealed", async () => {
  const board = await alice.create("Home", homePages);
  expect(framedBy(await open(board.id))).toBe(`frame-ancestors ${APP}`);
  const design = await open(board.id, "home-a.html");
  expect(framedBy(design)).toBeUndefined();
  const policy = design.headers.get("content-security-policy") ?? "";
  expect(policy).toMatch(/sandbox /);
  expect(policy).not.toContain("allow-same-origin");
  const page = await alice.create("Page", { "index.html": "x", "other.html": "y" });
  expect(framedBy(await open(page.id, "other.html"))).toBe(`frame-ancestors ${APP}`);
});

test("saving a board says what's wrong with it", async () => {
  expect((await boardOf([])).problems[0]).toMatch(/^board\.json can't be read.*Write it like this: \{/s);
  expect((await boardOf([{ items: [{ file: "notes.txt" }] }])).problems[0]).toContain("Show an HTML page, a picture");
  const many = Array.from({ length: 101 }, () => ({ file: "a.png" }));
  expect((await boardOf([{ items: many }])).problems[0]).toContain("at most 100 items");
  const { problems } = await boardOf([{ items: [{ file: "a.html" }, { file: "today.png" }] }], {
    "a.html": '<img src="gone.png">',
    "old.html": "x",
  });
  expect(problems).toEqual([
    "board.json shows today.png, which isn't saved. Save it or take it out.",
    "old.html isn't on the board, so people with a public link can't open it. Show it or remove it.",
    expect.stringContaining("gone.png"),
  ]);
});

test("words in board.json can't become markup", async () => {
  const nasty = '"><script>alert(1)</script>';
  const { id } = await boardOf([{ title: nasty, note: nasty, items: [{ file: "a.html", title: nasty, note: nasty }] }]);
  expect(await (await open(id)).text()).not.toContain("<script>alert");
});

test("people outside see what's on the board, not what was left off it", async () => {
  const { id } = await alice.create("Home", { ...homePages, "draft.html": "secret" });
  const made = await send(`/api/artifacts/${id}/public`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: '{"isPublic":true}',
  });
  const { publicLink } = await made.json<{ publicLink: string }>();
  const statusOf = async (path: string) => (await app.fetch(new Request(publicLink + path))).status;
  for (const path of ["", "home-a.html", "shared.css", "logos/dark.svg"]) expect(await statusOf(path)).toBe(200);
  for (const path of ["board.json", "draft.html"]) expect(await statusOf(path)).toBe(404);
});
