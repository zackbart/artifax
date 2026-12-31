import { expect, pageContent, test } from "../fixtures.ts";

const probe = (appUrl: string, other: string) => `<!doctype html><meta charset="utf-8"><h1>Probe</h1><ul></ul>
<script type="module">
const root = location.href.split("/").slice(0, 5).join("/") + "/_research";
const say = (name, words) => {
  const item = document.createElement("li");
  item.textContent = name + ": " + words;
  document.querySelector("ul").append(item);
};
const report = async (name, reach) => {
  try { say(name, await reach()); } catch (error) { say(name, "blocked, " + error.message); }
};
const sent = (method, path, body) => () => fetch(root + path, { method, body }).then((answer) => answer.status);
await report("rows", async () => (await research.query("SELECT name FROM plants ORDER BY name")).rows.map(({ name }) => name).join(", "));
await report("one value", async () => (await research.query("SELECT height FROM plants WHERE name = ?", ["Fern"])).rows[0].height);
await report("named", async () => (await research.query("tall", [30])).rows.length);
await report("files", async () => (await research.files({ folder: "notes" })).files[0].path);
await report("file", async () => (await fetch(research.file("notes/first note.txt"))).text());
await report("a write", () => research.query("DELETE FROM plants").then(() => "worked"));
await report("sending a file", sent("PUT", "/files/new.txt", "x"));
await report("another artifact", () => fetch("/${other}/" + root.split("/")[4] + "/_research/list").then((answer) => answer.status));
await report("the app", () => fetch("${appUrl}/api/artifacts").then(() => "reached"));
await report("origin", async () => self.origin);
</script>`;

test("a sealed page reads its own research, and only that", async ({ page, agent, url, browser, proof, appErrors }) => {
  const other = await agent.create("Other research", { "research.json": "{}" });
  const { id } = await agent.create("Plants", {
    "research.json": "{}",
    "index.html": "<h1>Soon</h1>",
    "public.json": JSON.stringify({ queries: { tall: "SELECT name FROM plants WHERE height > ?" } }),
  });
  await agent.call("change_research", {
    id,
    statements: [
      { sql: "CREATE TABLE plants (name TEXT, height INTEGER)" },
      { sql: "INSERT INTO plants VALUES ('Fern', 40), ('Moss', 2)" },
    ],
  });
  await agent.call("add_research_files", { id, files: [{ path: "notes/first note.txt", text: "Water it" }] });
  await agent.call("update_artifact", {
    id,
    basedOn: 1,
    files: [
      { path: "deep/er/probe.html", text: probe(url, other.id) },
      { path: "index.html", text: probe(url, other.id) },
    ],
  });
  await page.goto(`/a/${id}`);
  const seen = pageContent(page).getByRole("listitem");
  await expect(seen).toHaveCount(10);
  const words = await seen.allTextContents();
  expect(words.slice(0, 5)).toEqual([
    "rows: Fern, Moss",
    "one value: 40",
    "named: 1",
    "files: notes/first note.txt",
    "file: Water it",
  ]);
  expect(words[5]).toContain("a write: blocked, A query can only read");
  expect(words.slice(6)).toEqual([
    "sending a file: blocked, Failed to fetch",
    "another artifact: 403",
    "the app: blocked, Failed to fetch",
    "origin: null",
  ]);
  await proof("team");

  const content = await page.locator("iframe").getAttribute("src");
  const tab = await browser.newPage();
  await tab.goto(`${content}deep/er/probe.html`);
  await expect(tab.getByRole("listitem")).toHaveCount(10);
  await expect(tab.getByRole("listitem").first()).toHaveText("rows: Fern, Moss");

  const { publicLink } = await (
    await page.request.put(`/api/artifacts/${id}/public`, { data: { isPublic: true } })
  ).json();
  await tab.goto(publicLink);
  await expect(tab.getByRole("listitem")).toHaveCount(10);
  const outside = (await tab.getByRole("listitem").allTextContents()).slice(0, 6);
  expect(outside).toEqual([
    "rows: blocked, There is no query by that name for this page.",
    "one value: blocked, There is no query by that name for this page.",
    "named: 1",
    "files: blocked, Only the team can list files.",
    "file: There is no such file.",
    "a write: blocked, There is no query by that name for this page.",
  ]);
  await tab.close();
  appErrors.length = 0;
});

const saving = `<!doctype html><meta charset="utf-8"><h1>Plants</h1><a download="water.txt">Stored file</a><button>Plants as CSV</button>
<script type="module">
document.querySelector("a").href = research.file("notes/water.txt") + "?download";
document.querySelector("button").onclick = async () => {
  const { rows } = await research.query("SELECT name FROM plants");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(rows.map(({ name }) => name)));
  link.download = "plants.csv";
  link.click();
};
</script>`;

test("a page's buttons can save its stored files and files it makes", async ({ page, agent }) => {
  const { id } = await agent.create("Plants", { "research.json": "{}", "index.html": saving });
  await agent.call("change_research", {
    id,
    statements: [{ sql: "CREATE TABLE plants (name TEXT)" }, { sql: "INSERT INTO plants VALUES ('Fern')" }],
  });
  await agent.call("add_research_files", { id, files: [{ path: "notes/water.txt", text: "Water it" }] });
  await page.goto(`/a/${id}`);
  const saved = async (role: "link" | "button") => {
    const [download] = await Promise.all([page.waitForEvent("download"), pageContent(page).getByRole(role).click()]);
    const [name, stream] = [download.suggestedFilename(), await download.createReadStream()];
    return [name, (await stream.toArray()).join("")];
  };
  expect(await saved("link")).toEqual(["water.txt", "Water it"]);
  expect(await saved("button")).toEqual(["plants.csv", "Fern"]);
});
