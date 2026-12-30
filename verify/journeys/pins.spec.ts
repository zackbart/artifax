import { commentOn, discussion, dragOver, expectPinAt, openComments, pin } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";

const CHANGED = "This part has changed since";

const written = (body: string) => ({
  "index.html": `<!doctype html><html><head><meta charset="utf-8">
<style>body { font: 18px/1.6 system-ui; margin: 2rem 4rem }</style></head><body>${body}</body></html>`,
});

const cards = (spring: string, winter: string) =>
  written(
    [`Spring`, `Winter`]
      .map(
        (season, index) => `<section><h2>${season}</h2>
<p>This package costs ${index === 0 ? spring : winter} and includes two visits, a full report and photos.</p></section>`,
      )
      .join(""),
  );

const table = (rows: ReadonlyArray<readonly [name: string, state: string, id?: string]>) =>
  written(
    `<table>${rows
      .map(([name, state, id]) => `<tr><td>${name}</td><td${id === undefined ? "" : ` id="${id}"`}>${state}</td></tr>`)
      .join("")}</table>`,
  );

test("a comment on some words stays put when only another part still says them", async ({ page, agent, proof }) => {
  const draft = await agent.create("Seasons", cards("$180", "$180"));
  await page.goto(`/a/${draft.id}`);
  await openComments(page);
  await commentOn(page, () => dragOver(page, "$180"), "Too much");
  await agent.save(draft, cards("$160", "$180"));
  await expect(discussion(page, "Too much")).toContainText(CHANGED);
  await expectPinAt(page, 1, pageContent(page).getByText("costs $160"));
  await proof("still on spring");
});

test("a comment on a part with an id never leaves it, even for a twin in its old spot", async ({ page, agent }) => {
  const others = [
    ["Roof", "Pending", "s1"],
    ["Gutters", "Pending", "s2"],
  ] as const;
  const draft = await agent.create("Jobs", table([...others, ["Windows", "Pending", "s3"]]));
  await page.goto(`/a/${draft.id}`);
  await openComments(page);
  await commentOn(page, () => pageContent(page).locator("#s3").click(), "Is this done?");
  await agent.save(draft, table([["Windows", "Approved", "s3"], ...others, ["Windows", "Pending"]]));
  await expect(discussion(page, "Is this done?")).toContainText(CHANGED);
  await expectPinAt(page, 1, pageContent(page).locator("#s3"));
});

test("a comment follows its own row when rows are added above, or stays when that row changes", async ({
  page,
  agent,
  proof,
}) => {
  const jobs = [
    ["Roof", "Pending"],
    ["Gutters", "Pending"],
    ["Windows", "Pending"],
  ] as const;
  const draft = await agent.create("Jobs", table(jobs));
  await page.goto(`/a/${draft.id}`);
  await openComments(page);
  const row = (name: string) => pageContent(page).getByRole("row", { name });
  await commentOn(page, () => row("Gutters").getByText("Pending").click(), "Still waiting?");
  const added = await agent.save(draft, table([["Fence", "Pending"], ["Shed", "Pending"], ...jobs]));
  await expect(row("Fence")).toBeVisible();
  await expectPinAt(page, 1, row("Gutters"));
  await expect(discussion(page, "Still waiting?")).not.toContainText(CHANGED);
  await proof("followed its row");

  await agent.save(added, table([jobs[0], ["Gutters", "Done"], jobs[2]]));
  await expect(row("Fence")).toBeHidden();
  await expect(discussion(page, "Still waiting?")).toContainText(CHANGED);
  await expectPinAt(page, 1, row("Gutters"));
});

test("a comment follows its paragraph through a reorder, new wrappers and bold letters", async ({ page, agent }) => {
  const words = "Book before the end of March to get the early price.";
  const draft = await agent.create("Offer", written(`<p>${words}</p><p>We clean gutters.</p><p>Call us any time.</p>`));
  await page.goto(`/a/${draft.id}`);
  await openComments(page);
  await commentOn(page, () => pageContent(page).getByText(words).click(), "Which year?");
  await agent.save(
    draft,
    written(
      `<h1>Offer</h1><p>Call us any time.</p><p>We clean gutters.</p><div><p><b>B</b>${words.slice(1)}</p></div>`,
    ),
  );
  await expect(pageContent(page).getByRole("heading", { name: "Offer" })).toBeVisible();
  await expectPinAt(page, 1, pageContent(page).locator("div p"));
  await expect(discussion(page, "Which year?")).not.toContainText(CHANGED);
});

test("pins leave with the parts they mark, and come back with them", async ({ page, agent, proof }) => {
  const lines = Array.from({ length: 30 }, (_, index) => `<p>Line ${index}</p>`).join("");
  const draft = await agent.create("Panels", {
    ...written(`<div id="box" style="height: 200px; overflow: auto; border: 1px solid">${lines}</div>
<p id="secret">A secret</p><section style="height: 1800px; background: #eee">Tall</section>
<a href="chart.svg">See the chart</a>`),
    "chart.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle r="90" /></svg>',
  });
  await page.goto(`/a/${draft.id}`);
  const content = pageContent(page);
  await openComments(page);
  await commentOn(page, () => content.getByText("Line 1", { exact: true }).click(), "In the box");
  await commentOn(page, () => content.locator("#secret").click(), "Out of the box");
  await commentOn(page, () => content.locator("section").click({ position: { x: 300, y: 200 } }), "So tall");

  await content.locator("#box").evaluate((box) => box.scrollTo(0, 400));
  await expect(pin(page, 1)).toBeHidden();
  await expect(discussion(page, "In the box")).not.toContainText("Hidden");
  await proof("scrolled out of its box");
  await content.locator("#secret").evaluate((part) => (part.style.visibility = "hidden"));
  await expect(pin(page, 2)).toBeHidden();
  await expect(discussion(page, "Out of the box")).toContainText("Hidden right now");
  await content.locator("body").evaluate(() => window.scrollTo(0, 700));
  await expect(pin(page, 3)).toBeInViewport();

  await content.getByRole("link", { name: "See the chart" }).click();
  await expect(pin(page, 3)).toBeHidden();
  await discussion(page, "Out of the box").getByRole("button").first().click();
  await expectPinAt(page, 2, content.locator("#secret"));
});
