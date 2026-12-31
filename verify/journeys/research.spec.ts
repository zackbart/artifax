import type { Page } from "@playwright/test";
import type { agentFor } from "../agent.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { roofers, rooferSite } from "../samples.ts";

type Agent = ReturnType<typeof agentFor>;

const SCRAPED = `<!doctype html><title>Slate roofs</title><h1>Slate roofs</h1><script>document.title = "ran"</script>`;

const paint = async (page: Page, color: string) => {
  const drawn = await page.context().newPage();
  await drawn.setViewportSize({ width: 320, height: 200 });
  await drawn.setContent(
    `<body style="margin:0;height:100vh;background:repeating-linear-gradient(115deg, ${color} 0 22px, #0003 22px 25px), ${color}">`,
  );
  const picture = await drawn.screenshot();
  await drawn.close();
  return picture;
};

const load = async (page: Page, agent: Agent, title: string) => {
  const { id } = await agent.create(title, { "research.json": "{}" });
  const { link } = await agent.call<{ link: string }>("add_research_files", {
    id,
    files: [
      { path: "notes/calls.txt", text: "Rang six of them on Monday." },
      { path: "sources/roofs.example.com/visit~8685594c925d", text: SCRAPED, type: "text/html" },
      { path: "roofers.json", text: JSON.stringify(roofers) },
    ],
  });
  for (const [name, color] of [
    ["slate", "#4a5a63"],
    ["tile", "#b5622d"],
  ] as const) {
    const sent = await fetch(`${link}/photos/${name}.png`, {
      method: "PUT",
      body: new Uint8Array(await paint(page, color)),
    });
    expect(sent.status).toBe(200);
  }
  await agent.call("change_research", {
    id,
    statements: [
      { sql: "CREATE TABLE roofers (name TEXT, town TEXT, price INTEGER, quote TEXT, photo TEXT, notes TEXT)" },
      { sql: "CREATE TABLE visits (day TEXT, roofer TEXT)" },
      {
        sql: `INSERT INTO roofers SELECT value ->> 'name', value ->> 'town', value ->> 'price', value ->> 'quote',
              value ->> 'photo', value ->> 'notes' FROM json_each(?)`,
        params: [{ file: "roofers.json" }],
      },
      { sql: "INSERT INTO visits VALUES ('2026-04-02', 'Ridge & Co')" },
    ],
  });
  return id;
};

const addSite = (agent: Agent, id: string) =>
  agent.call<{ problems: ReadonlyArray<string> }>("update_artifact", {
    id,
    basedOn: 1,
    files: Object.entries(rooferSite).map(([path, text]) => ({ path, text })),
  });

const holdNext = async (page: Page, address: RegExp) => {
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  await page.route(
    address,
    async (route) => {
      await released;
      await route.continue();
    },
    { times: 1 },
  );
  return release;
};

const data = (page: Page) => page.locator(".data");

test("an agent's research is looked through, gets its own site, and is shared then stopped", async ({
  page,
  agent,
  browser,
  proof,
}) => {
  test.setTimeout(60_000);
  const id = await load(page, agent, "Roofers near us");
  await page.goto(`/a/${id}`);

  await expect(data(page).getByRole("button", { name: "roofers 120" })).toHaveAttribute("aria-pressed", "true");
  await expect(data(page).getByRole("columnheader", { name: "price" })).toBeVisible();
  await expect(data(page)).toContainText("1 to 50 of 120");
  await expect(page.getByRole("button", { name: "Edit" })).toBeHidden();
  await proof("table");
  await data(page).getByRole("button", { name: "Row 1", exact: true }).click();
  const row = page.getByRole("complementary", { name: "Row 1" });
  await expect(row).toContainText("Called twice.");
  await expect(row).toContainText("The end.");
  await proof("whole-row");
  await row.getByRole("button", { name: "Close" }).click();
  await data(page).getByRole("button", { name: "Next" }).click();
  await data(page).getByRole("button", { name: "Next" }).click();
  await expect(data(page)).toContainText("101 to 120 of 120");
  await expect(data(page).getByRole("button", { name: "Next" })).toBeDisabled();

  await data(page).getByRole("button", { name: "Files 5" }).click();
  await expect(data(page).getByRole("listitem")).toHaveText([
    "notes/1 file",
    "photos/2 files",
    "sources/1 file",
    /^roofers\.json.*Download$/,
  ]);
  await proof("files");
  await data(page).getByLabel("Search files").fill("VISIT");
  const scraped = data(page).getByRole("link", { name: /visit~/ });
  const [opened] = await Promise.all([page.waitForEvent("popup"), scraped.first().click()]);
  await expect(opened.locator("pre")).toHaveText(SCRAPED);
  const [stored] = await Promise.all([
    opened.waitForEvent("download"),
    opened.goto(opened.url().replace("?text", "")).catch(() => {}),
  ]);
  expect(stored.suggestedFilename()).toContain("visit");
  await opened.close();
  await data(page).getByLabel("Search files").fill("");
  await data(page).getByRole("button", { name: "photos/" }).click();
  await expect(data(page).getByRole("listitem")).toHaveCount(2);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    data(page).getByRole("link", { name: "Download slate.png" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("slate.png");
  await proof("folder");

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Share outside the team" }).click();
  const share = page.getByRole("complementary", { name: "Share" });
  await expect(share).toContainText("It needs its own page");
  await expect(share.getByRole("button")).toHaveCount(0);

  expect((await addSite(agent, id)).problems).toEqual([]);
  const site = pageContent(page);
  await expect(site.getByRole("heading", { name: "Roofers near us" })).toBeVisible();
  await site.getByLabel("Town").selectOption("Dover");
  await expect(site.locator("#summary")).toHaveText("30 roofers in Dover");
  await expect
    .poll(() =>
      site
        .locator("li img")
        .first()
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(320);
  await site.getByLabel("Under").fill("200");
  await expect(site.locator("#summary")).toHaveText("10 roofers in Dover");
  await proof("own-page");

  await page.getByRole("button", { name: "See the data" }).click();
  await expect(data(page).getByRole("button", { name: "roofers 120" })).toBeVisible();
  await page.getByRole("button", { name: "See the page" }).click();
  await expect(site.locator("#summary")).toHaveText("10 roofers in Dover");

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Share outside the team" }).click();
  await expect(share).toContainText("People outside get the page, and can read:");
  await expect(share.getByRole("listitem")).toHaveText([
    "towns: town, roofers, and cheapest",
    "by-town: name, price, and photo",
    "photos/: 2 files, and any added later",
  ]);
  await proof("before-sharing");
  await share.getByRole("button", { name: "Create a public link" }).click();
  const link = await share.getByLabel("Public link").inputValue();
  await proof("shared");

  const outside = await browser.newContext();
  const visitor = await outside.newPage();
  await visitor.goto(`${link}?town=Hythe&under=200`);
  await expect(visitor.locator("#summary")).toHaveText(/^\d+ roofers in Hythe$/);
  await expect
    .poll(() =>
      visitor
        .locator("li img")
        .first()
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(320);
  await visitor.getByLabel("Town").selectOption("Margate");
  await expect(visitor).toHaveURL(/\?town=Margate&under=200$/);
  await visitor.reload();
  await expect(visitor.locator("#summary")).toHaveText(/ roofers in Margate$/);
  await visitor.getByRole("link", { name: "By town" }).click();
  await expect(visitor.getByRole("row")).toHaveCount(4);
  await visitor.screenshot({ path: ".verify/proof/research-visitor.png" });
  const tried = await visitor.evaluate(async (root) => {
    const ask = async (path: string, init?: RequestInit) => (await fetch(`${root}_research/${path}`, init)).status;
    const query = (text: string) => ask("query", { method: "POST", body: JSON.stringify({ query: text }) });
    return [
      await query("SELECT notes FROM roofers"),
      await query("visits"),
      await ask("list"),
      await ask("files/notes/calls.txt"),
      await ask("files/roofers.json"),
      (await fetch(`${root}public.json`)).status,
    ];
  }, link);
  expect(tried).toEqual([400, 400, 403, 404, 404, 404]);

  await share.getByRole("button", { name: "Turn off" }).click();
  await expect(share).toContainText("Only your team can open this");
  await visitor.goto(link);
  await expect(visitor.getByText("It may have been turned off")).toBeVisible();
  await outside.close();
});

test("rows keep their own numbers while the next page loads, and Next only counts once", async ({ page, agent }) => {
  const id = await load(page, agent, "Roofers to count");
  await page.goto(`/a/${id}`);
  await expect(data(page)).toContainText("1 to 50 of 120");
  const next = data(page).getByRole("button", { name: "Next" });
  const name = data(page).locator("tbody tr").first().locator("td").first();
  const firstName = await name.textContent();
  const release = await holdNext(page, /research\/page\?.*from=50/);
  await next.click();
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await expect(name).toHaveText(firstName!);
  await expect(data(page)).toContainText("1 to 50 of 120");
  await next.press("Enter");
  await data(page).getByRole("button", { name: "Row 1", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Row 1" })).toContainText(firstName!);
  release();
  await expect(data(page)).toContainText("51 to 100 of 120");
  await expect(page.getByRole("complementary", { name: "Row 1" })).toBeHidden();
  await expect(data(page).getByRole("button", { name: "Row 51", exact: true })).toBeVisible();
  await expect(name).not.toHaveText(firstName!);
});

test("a row that moved while someone was looking is never mixed up with another", async ({ page, agent, proof }) => {
  const { id } = await agent.create("Fruit", { "research.json": "{}" });
  const change = (...statements: ReadonlyArray<string>) =>
    agent.call("change_research", { id, statements: statements.map((sql) => ({ sql })) });
  await change(
    "CREATE TABLE fruit (id INTEGER PRIMARY KEY, name TEXT)",
    "INSERT INTO fruit VALUES (1, 'Apple'), (2, 'Pear'), (3, 'Banana')",
  );
  await page.goto(`/a/${id}`);
  const rows = data(page).locator("tbody tr");
  await expect(rows).toHaveText(["11Apple", "22Pear", "33Banana"]);
  await change("DELETE FROM fruit WHERE id = 1", "INSERT INTO fruit VALUES (4, 'Lime')");
  await data(page).getByRole("button", { name: "Row 2", exact: true }).click();
  const row = page.getByRole("complementary", { name: "Row 2" });
  await expect(row.getByRole("alert")).toContainText("This table changed");
  await expect(row).not.toContainText("Banana");
  await expect(rows).toHaveText(["12Pear", "23Banana", "34Lime"]);
  await proof("table-changed");
  await data(page).getByRole("button", { name: "Row 1", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Row 1" })).toContainText("Pear");
});

test("an open row and its table keep up when an agent changes them", async ({ page, agent, proof }) => {
  test.setTimeout(60_000);
  const { id } = await agent.create("Fruit bowl", { "research.json": "{}" });
  const change = (...statements: ReadonlyArray<string>) =>
    agent.call("change_research", { id, statements: statements.map((sql) => ({ sql })) });
  await change(
    "CREATE TABLE fruit (id INTEGER PRIMARY KEY, name TEXT)",
    "INSERT INTO fruit VALUES (1, 'Pear'), (2, 'Banana'), (3, 'Lime')",
  );
  await page.goto(`/a/${id}`);
  const rows = data(page).locator("tbody tr");
  const choose = async (number: number) => {
    await data(page)
      .getByRole("button", { name: `Row ${number}`, exact: true })
      .click();
    return page.getByRole("complementary", { name: `Row ${number}` });
  };
  const second = await choose(2);
  await expect(second).toContainText("Banana");

  await change("INSERT INTO fruit VALUES (4, 'Plum')");
  await expect(rows).toHaveCount(4, { timeout: 10_000 });
  await expect(second).toContainText("Banana");
  await expect(second.getByRole("alert")).toHaveCount(0);

  await change("DELETE FROM fruit WHERE id = 1");
  await expect(rows).toHaveText(["12Banana", "23Lime", "34Plum"], { timeout: 10_000 });
  await expect(second.getByRole("alert")).toContainText("This table changed");
  await expect(second).not.toContainText("Banana");
  await proof("open-row-moved");

  const last = await choose(3);
  await expect(last).toContainText("Plum");
  await change("UPDATE fruit SET name = 'Fig' WHERE id = 4");
  await expect(rows).toHaveText(["12Banana", "23Lime", "34Fig"], { timeout: 10_000 });
  await expect(last.getByRole("alert")).toContainText("This table changed");
  await expect(last).not.toContainText("Plum");

  await expect(await choose(3)).toContainText("Fig");
  await change("DELETE FROM fruit WHERE id = 4");
  await expect(rows).toHaveCount(2, { timeout: 10_000 });
  await expect(last.getByRole("alert")).toContainText("This table changed");
  await expect(last).not.toContainText("Fig");
});

test("someone on the last page is taken to rows that are still there when an agent deletes the rest", async ({
  page,
  agent,
}) => {
  const id = await load(page, agent, "Roofers to thin out");
  await page.goto(`/a/${id}`);
  await data(page).getByRole("button", { name: "Next" }).click();
  await expect(data(page)).toContainText("51 to 100 of 120");
  await data(page).getByRole("button", { name: "Next" }).click();
  await expect(data(page)).toContainText("101 to 120 of 120");
  await agent.call("change_research", {
    id,
    statements: [{ sql: "DELETE FROM roofers WHERE rowid NOT IN (SELECT rowid FROM roofers ORDER BY rowid LIMIT 30)" }],
  });
  await expect(data(page).locator("tbody tr")).toHaveCount(30, { timeout: 12_000 });
  await expect(data(page).getByRole("button", { name: "Row 1", exact: true })).toBeVisible();
  await expect(data(page)).not.toContainText("101 to");
});

test("nothing is shared before a person has seen what people get", async ({ page, agent, appErrors, proof }) => {
  const id = await load(page, agent, "Roofers to share");
  await addSite(agent, id);
  await page.goto(`/a/${id}`);
  await pageContent(page).getByRole("heading", { name: "Roofers near us" }).waitFor();
  const release = await holdNext(page, /research\/sharing/);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Share outside the team" }).click();
  const share = page.getByRole("complementary", { name: "Share" });
  const create = share.getByRole("button", { name: "Create a public link" });
  await expect(create).toBeDisabled();
  await proof("still-loading");
  release();
  await expect(share.getByRole("listitem")).toHaveCount(3);
  await expect(create).toBeEnabled();

  await page.route(/research\/sharing/, (route) => route.fulfill({ status: 500 }));
  await page.reload();
  await pageContent(page).getByRole("heading", { name: "Roofers near us" }).waitFor();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Share outside the team" }).click();
  await expect(share.getByRole("alert")).toContainText("didn't load", { timeout: 15_000 });
  await expect(create).toBeDisabled();
  await proof("did-not-load");
  await page.unroute(/research\/sharing/);
  await expect(share.getByRole("listitem")).toHaveCount(3, { timeout: 15_000 });
  await expect(create).toBeEnabled();
  expect(new Set(appErrors.splice(0))).toEqual(new Set([expect.stringContaining("500")]));
});

test("people comment on a research page, but aren't offered a copy they can't have", async ({ page, agent, proof }) => {
  const id = await load(page, agent, "Roofers to discuss");
  await addSite(agent, id);
  await page.goto(`/a/${id}`);
  await pageContent(page).getByRole("heading", { name: "Roofers near us" }).waitFor();
  await page.getByRole("button", { name: "Comments" }).click();
  await page.getByRole("button", { name: "Add a comment" }).click();
  await pageContent(page).getByRole("heading", { name: "Roofers near us" }).click();
  await page.getByRole("textbox").fill("Which ones do slate?");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByRole("button", { name: "Comments 1" })).toBeVisible();
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Share outside the team" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Make a copy" })).toHaveCount(0);
  await proof("no-copy");
});

test("someone renames research that has no page", async ({ page, agent, proof }) => {
  const id = await load(page, agent, "Untitled roofers");
  await page.goto(`/a/${id}`);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const title = page.getByLabel("Title");
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Untitled roofers");
  await proof("renaming");
  await title.fill("Roofers by town");
  await title.press("Enter");
  await expect(page.getByRole("heading", { name: "Roofers by town" })).toBeVisible();
  await expect(title).toBeHidden();
  expect(await agent.call("read_artifact", { id })).toMatchObject({ title: "Roofers by town" });
});

test("a row opens, closes and gives its place back from the keyboard", async ({ page, agent }) => {
  const id = await load(page, agent, "Roofers by keyboard");
  await page.goto(`/a/${id}`);
  const button = (number: number) => data(page).getByRole("button", { name: `Row ${number}`, exact: true });
  const panel = (number: number) => page.getByRole("complementary", { name: `Row ${number}`, exact: true });
  await button(2).press("Enter");
  await expect(panel(2)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel(2).getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel(2)).toBeHidden();
  await expect(button(2)).toBeFocused();
  await button(3).click();
  await expect(panel(3)).toBeFocused();
  await button(4).click();
  await expect(panel(4)).toBeFocused();
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(panel(4)).toBeVisible();
  await panel(4).getByRole("button", { name: "Close" }).click();
  await expect(button(4)).toBeFocused();
});

test("rows that can't load say so, and nothing is skipped once someone is back online", async ({
  page,
  agent,
  appErrors,
  proof,
}) => {
  test.setTimeout(60_000);
  const id = await load(page, agent, "Roofers on a train");
  await page.goto(`/a/${id}`);
  await expect(data(page)).toContainText("1 to 50 of 120");
  const row = page.getByRole("complementary", { name: "Row 3", exact: true });
  const next = data(page).getByRole("button", { name: "Next" });
  await page.context().setOffline(true);
  await data(page).getByRole("button", { name: "Row 3", exact: true }).click();
  await expect(row.getByRole("alert")).toContainText("This row didn't load", { timeout: 3_000 });
  await proof("row-offline");
  await page.context().setOffline(false);
  await expect(row).toContainText("weeks");
  await row.getByRole("button", { name: "Close" }).click();

  await page.context().setOffline(true);
  await next.click();
  const alert = data(page).getByRole("alert");
  await expect(alert).toHaveText("Those rows didn't load. Trying again.", { timeout: 3_000 });
  await expect(data(page)).toContainText("1 to 50 of 120");
  await expect(next).toBeDisabled();
  await proof("next-offline");
  await page.context().setOffline(false);
  await expect(data(page)).toContainText("51 to 100 of 120");
  await expect(alert).toBeHidden();

  await page.context().setOffline(true);
  await expect(alert).toHaveText("These rows may be out of date. Trying again.", { timeout: 10_000 });
  await expect(data(page)).toContainText("51 to 100 of 120");
  await page.context().setOffline(false);
  await expect(alert).toBeHidden({ timeout: 10_000 });
  await next.click();
  await expect(data(page)).toContainText("101 to 120 of 120");
  expect(appErrors.splice(0).length).toBeGreaterThan(0);
});

test("files someone is looking through refresh where they are", async ({ page, agent, proof }) => {
  const id = await load(page, agent, "Roofers to browse");
  const add = (...paths: ReadonlyArray<string>) =>
    agent.call("add_research_files", { id, files: paths.map((path) => ({ path, text: "x" })) });
  await add(...Array.from({ length: 130 }, (_, at) => `many/n${String(at).padStart(3, "0")}.txt`));
  await page.goto(`/a/${id}`);
  await data(page).getByRole("button", { name: "Files 135" }).click();
  await data(page).getByRole("button", { name: "photos/" }).click();
  const search = data(page).getByRole("searchbox");
  await search.fill("sl");
  const entries = data(page).getByRole("listitem");
  await expect(entries).toHaveCount(1);
  await add("photos/slope.txt");
  await expect(entries).toHaveCount(2, { timeout: 10_000 });
  await expect(data(page).getByRole("button", { name: "Files 136" })).toBeVisible();
  await expect(search).toHaveValue("sl");
  await expect(data(page).getByRole("navigation", { name: "Folder" })).toContainText("photos");
  await proof("still-there");

  await data(page).getByRole("navigation", { name: "Folder" }).getByRole("button", { name: "Files" }).click();
  await data(page).getByRole("button", { name: "many/" }).click();
  await data(page).getByRole("button", { name: "Show more" }).click();
  await expect(entries).toHaveCount(130);
  await agent.call("delete_research_files", { id, paths: ["many/n000.txt"] });
  await expect(entries).toHaveCount(129, { timeout: 10_000 });
});

for (const [width, height] of [
  [768, 1024],
  [660, 800],
] as const) {
  test(`an open row leaves room for the table on a screen ${width} wide`, async ({ page, agent, proof }) => {
    await page.setViewportSize({ width, height });
    const id = await load(page, agent, `Roofers at ${width}`);
    await page.goto(`/a/${id}`);
    await data(page).getByRole("button", { name: "Row 1", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Row 1", exact: true });
    await expect(panel).toContainText("The end.");
    await proof("row-open");
    const boxOf = async (part: string) => (await data(page).locator(part).boundingBox())!;
    const [rows, footer, row] = [await boxOf(".rows"), await boxOf("footer"), await boxOf(".whole-row")];
    expect(rows.width).toBeGreaterThan(400);
    expect(rows.height).toBeGreaterThan(200);
    expect(row.y).toBeGreaterThanOrEqual(footer.y + footer.height);
    expect(row.y + row.height).toBeLessThanOrEqual(height);
    await expect(data(page).getByRole("button", { name: "Next" })).toBeInViewport({ ratio: 1 });
  });
}

test("an agent's picture of a page waits for its data", async ({ page, agent }) => {
  test.setTimeout(60_000);
  const id = await load(page, agent, "Roofers to look at");
  const slow = `WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 3000000) SELECT count(*) AS n FROM c`;
  await agent.call("update_artifact", {
    id,
    basedOn: 1,
    files: [
      {
        path: "index.html",
        text: `<!doctype html><title>Slow</title><body><script type="module">
          await research.query(${JSON.stringify(slow)});
          const { rows } = await research.query(${JSON.stringify(slow)});
          document.body.append(Object.assign(document.createElement("div"), { style: "height:4321px", textContent: rows[0].n }));
        </script>`,
      },
    ],
  });
  const { shown, problems } = await agent.look({ id });
  expect(problems).toEqual([]);
  expect(shown).toMatch(/of 43\d\d pixels/);
});

for (const { name, width, height, colorScheme } of [
  { name: "phone", width: 390, height: 844, colorScheme: "light" as const },
  { name: "dark desktop", width: 1280, height: 800, colorScheme: "dark" as const },
])
  test(`the data fits a ${name} screen`, async ({ page, agent, proof }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    const id = await load(page, agent, `Roofers on a ${name}`);
    await page.goto(`/a/${id}`);
    await expect(data(page)).toContainText("1 to 50 of 120");
    const fits = async () => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over).toBeLessThanOrEqual(0);
    };
    await fits();
    const [rows, pages] = await Promise.all([
      data(page).locator(".rows").boundingBox(),
      data(page).locator("footer").boundingBox(),
    ]);
    expect(pages!.y).toBeGreaterThanOrEqual(rows!.y + rows!.height);
    await proof("table");
    await data(page).getByRole("button", { name: "Row 2", exact: true }).click();
    await expect(page.getByRole("complementary", { name: "Row 2" })).toContainText("weeks");
    await proof("whole-row");
    await data(page)
      .getByRole("button", { name: /^Files/ })
      .click();
    await expect(data(page).getByRole("listitem").first()).toBeVisible();
    await fits();
    await proof("files");
    await addSite(agent, id);
    await expect(pageContent(page).getByRole("heading", { name: "Roofers near us" })).toBeVisible();
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Share outside the team" }).click();
    await expect(page.getByRole("complementary", { name: "Share" }).getByRole("listitem")).toHaveCount(3);
    await fits();
    await proof("before-sharing");
  });
