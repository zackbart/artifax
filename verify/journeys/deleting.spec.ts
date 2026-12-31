import type { Page } from "@playwright/test";
import { openComments } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { eavesdrop, heading, homePages, launchPlan, pitch, rooferSite, springPlan } from "../samples.ts";

const LONG_TITLE = "Everything we know about the spring package, its price, and what changed since the last review";
const FOR_GOOD = "It will be deleted for the whole team, and this can't be undone.";
const TABLES_TOO = "Its tables and stored files go too.";
const LINK_STOPS = "Its public link will stop working.";

const more = (page: Page) => page.getByRole("button", { name: "More" });
const question = (page: Page) => page.getByRole("alertdialog");
const answer = (page: Page, name: string) => question(page).getByRole("button", { name, exact: true });
const listed = (page: Page, title: string) => page.getByRole("link", { name: new RegExp(title) });
const goneNotice = (page: Page) => page.getByText("This page was deleted, or the link is wrong.");

const choose = async (page: Page) => {
  await more(page).click();
  await page.getByRole("menuitem").last().click();
  await expect(question(page)).toBeVisible();
};

const only404s = (errors: Array<string>) => {
  expect(errors.splice(0).filter((error) => !error.includes("404"))).toEqual([]);
};

test("someone deletes a page after being asked, and it's gone from the list", async ({ page, agent, proof }) => {
  const { id } = await agent.create("Old price list", heading("Prices"));
  await page.goto("/");
  await listed(page, "Old price list").click();
  await expect(pageContent(page).getByRole("heading")).toHaveText("Prices");

  await more(page).click();
  await expect(page.getByRole("menuitem").last()).toHaveText("Delete");
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(question(page)).toHaveAccessibleName("Delete “Old price list”?");
  await expect(question(page).getByRole("paragraph")).toHaveText([FOR_GOOD]);
  await expect(answer(page, "Cancel")).toBeFocused();
  await proof("asked");
  await page.keyboard.press("Enter");
  await expect(question(page)).toBeHidden();
  await expect(more(page)).toBeFocused();

  await choose(page);
  await page.keyboard.press("Escape");
  await expect(question(page)).toBeHidden();
  await expect(pageContent(page).getByRole("heading")).toHaveText("Prices");
  expect(await agent.call("read_artifact", { id })).toMatchObject({ save: 1 });

  await choose(page);
  await answer(page, "Delete").click();
  await page.waitForURL((address) => address.pathname === "/");
  await expect(page.getByRole("tab", { name: "Mine" })).toBeVisible();
  await expect(listed(page, "Old price list")).toHaveCount(0);
  await proof("gone from the list");
  expect(await agent.refusal("read_artifact", { id })).toContain("may have been deleted");
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Mine" })).toBeVisible();
});

for (const { kind, files } of [
  { kind: "page", files: launchPlan },
  { kind: "doc", files: springPlan },
  { kind: "deck", files: pitch },
  { kind: "brand kit", files: eavesdrop },
  { kind: "design board", files: homePages },
]) {
  test(`Delete comes last on a ${kind}, and works`, async ({ page, agent }) => {
    const { id } = await agent.create(`A ${kind} to lose`, files);
    await page.goto(`/a/${id}`);
    await expect(page.locator("iframe")).toBeVisible();
    await choose(page);
    await expect(question(page).getByRole("paragraph")).toHaveText([FOR_GOOD]);
    await answer(page, "Delete").click();
    await page.waitForURL((address) => address.pathname === "/");
    expect(await agent.refusal("read_artifact", { id })).toContain("may have been deleted");
  });
}

test("deleting research says its tables, files and public link go too", async ({ page, agent, appErrors, proof }) => {
  const { id } = await agent.create("Roofers", { ...rooferSite, "research.json": "{}" });
  await agent.call("change_research", {
    id,
    statements: [{ sql: "CREATE TABLE roofers (name TEXT, town TEXT, price INTEGER, photo TEXT)" }],
  });
  await page.goto(`/a/${id}`);
  await expect(pageContent(page).getByRole("heading")).toHaveText("Roofers near us");
  await choose(page);
  await expect(question(page).getByRole("paragraph")).toHaveText([FOR_GOOD, TABLES_TOO]);
  await answer(page, "Cancel").click();

  await more(page).click();
  await page.getByRole("menuitem", { name: "Share outside the team" }).click();
  await page.getByRole("button", { name: "Create a public link" }).click();
  const link = await page.getByLabel("Public link").inputValue();
  expect((await page.request.get(link)).status()).toBe(200);

  await page.getByRole("button", { name: "See the data" }).click();
  await expect(page.locator(".data")).toBeVisible();
  await choose(page);
  await expect(question(page).getByRole("paragraph")).toHaveText([FOR_GOOD, TABLES_TOO, LINK_STOPS]);
  await proof("asked");
  await answer(page, "Delete").click();
  await page.waitForURL((address) => address.pathname === "/");
  await expect(listed(page, "Roofers")).toHaveCount(0);
  expect((await page.request.get(link)).status()).toBe(404);
  only404s(appErrors);
});

test("a delete that fails says so and leaves everything where it was", async ({ page, agent, appErrors, proof }) => {
  const { id } = await agent.create("Crew rota", heading("Crews"));
  await page.goto(`/a/${id}`);
  await expect(pageContent(page).getByRole("heading")).toHaveText("Crews");
  await choose(page);
  await page.context().setOffline(true);
  await answer(page, "Delete").click();
  await expect(question(page).getByRole("alert")).toHaveText("That didn't work. Try again.");
  await proof("did not work");
  await expect(pageContent(page).getByRole("heading")).toHaveText("Crews");
  await page.context().setOffline(false);
  await answer(page, "Cancel").click();
  await choose(page);
  await expect(question(page).getByRole("alert")).toBeHidden();

  await page.route(
    (address) => address.pathname === `/api/artifacts/${id}`,
    async (route) => {
      if (route.request().method() !== "DELETE") return route.continue();
      await route.fetch();
      return route.abort();
    },
    { times: 100 },
  );
  await answer(page, "Delete").click();
  await expect(question(page).getByRole("alert").or(goneNotice(page))).toBeVisible();
  await expect(goneNotice(page)).toBeVisible();
  await expect(question(page)).toBeHidden();
  appErrors.length = 0;
});

test("someone else with it open and words unsent sees it's gone, and nothing breaks", async ({
  page,
  browser,
  agent,
  appErrors,
  proof,
  url,
}) => {
  const { id } = await agent.create("Van hire", heading("Vans"));
  await page.goto(`/a/${id}`);
  await openComments(page);
  await page.getByRole("button", { name: "Add a comment" }).click();
  await pageContent(page).getByRole("heading").click();
  await page.getByLabel("Write a comment").fill("Which vans do we");

  const context = await browser.newContext({ baseURL: url, extraHTTPHeaders: { "x-dev-user": "bob@example.com" } });
  const bobs = await context.newPage();
  await bobs.goto(`/a/${id}`);
  await choose(bobs);
  await answer(bobs, "Delete").click();
  await bobs.waitForURL((address) => address.pathname === "/");
  await context.close();

  await expect(goneNotice(page)).toBeVisible();
  await proof("gone while writing a comment");
  await page.getByRole("link", { name: "See all pages" }).click();
  await expect(page.getByRole("tab", { name: "Mine" })).toBeVisible();
  only404s(appErrors);
});

test("words not saved yet never hold anyone on a doc that was deleted", async ({ page, agent, appErrors }) => {
  const asked: Array<string> = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  const words = pageContent(page).getByRole("textbox", { name: "Doc" });
  const unsaved = page.getByText("Not saved yet. Trying again.");
  const write = async (id: string) => {
    await page.route(/\/doc$/, (route) => route.abort());
    await page.goto(`/a/${id}`);
    await words.getByText("We will run two crews").click();
    await page.keyboard.type("Hold on. ");
    await expect(unsaved).toBeVisible();
  };

  const mine = await agent.create("Spring plan", springPlan);
  await write(mine.id);
  await choose(page);
  await answer(page, "Delete").click();
  await page.waitForURL((address) => address.pathname === "/");

  const theirs = await agent.create("Summer plan", springPlan);
  await write(theirs.id);
  await agent.remove(theirs);
  await expect(goneNotice(page)).toBeVisible();
  await page.getByRole("link", { name: "See all pages" }).click();
  await expect(page.getByRole("tab", { name: "Mine" })).toBeVisible();
  expect(asked).toEqual([]);
  appErrors.length = 0;
});

for (const { name, width, height, colorScheme } of [
  { name: "phone", width: 360, height: 740, colorScheme: "light" as const },
  { name: "dark phone", width: 360, height: 740, colorScheme: "dark" as const },
  { name: "dark laptop", width: 1280, height: 800, colorScheme: "dark" as const },
]) {
  test(`the question fits a ${name}, long title and all`, async ({ page, agent, appErrors, proof }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    const { id } = await agent.create(LONG_TITLE, { "research.json": "{}", ...heading("Spring package") });
    await page.goto(`/a/${id}`);
    await expect(pageContent(page).getByRole("heading")).toBeVisible();
    await page.route(
      (address) => address.pathname === `/api/artifacts/${id}`,
      (route) => (route.request().method() === "DELETE" ? route.abort() : route.continue()),
    );
    await choose(page);
    await proof("asked");
    await answer(page, "Delete").click();
    await expect(question(page).getByRole("alert")).toBeVisible();
    for (const button of ["Cancel", "Delete"]) await expect(answer(page, button)).toBeInViewport({ ratio: 1 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await proof("did not work");
    appErrors.length = 0;
  });
}
