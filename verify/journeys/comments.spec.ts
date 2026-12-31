import { commentOn, discussion, dragOver, expectPinAt, openComments, pin } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { heading } from "../samples.ts";

const PRICING = (price: string, more = "") => ({
  "index.html": `<!doctype html><meta charset="utf-8"><style>body { font: 18px system-ui; padding: 2rem }</style>
${more}<h1>Spring pricing</h1>
<p id="price">The spring package costs ${price} and includes two visits.</p>
<p>Book before the end of March.</p>
<button onclick="this.textContent = 'Booked'">Book now</button>`,
});

interface Threads {
  readonly threads: ReadonlyArray<{ readonly thread: string; readonly about: { readonly words: string } }>;
}

test("a comment on some words reaches an agent, who fixes them and answers", async ({ page, agent, proof }) => {
  const draft = await agent.create("Spring pricing", PRICING("$180"));
  await page.goto(`/a/${draft.id}`);
  const comments = page.getByRole("complementary", { name: "Comments" });
  await page.getByRole("button", { name: "Comments" }).click();
  await comments.getByRole("button", { name: "Add a comment" }).click();
  await dragOver(page, "$180");
  await expect(comments.locator(".about")).toHaveText("$180");
  await comments.getByLabel("Write a comment").fill("This should be $160.");
  await proof("writing");
  await comments.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByRole("button", { name: "Comment 1" })).toBeVisible();
  await proof("pinned");

  const { threads } = await agent.call<Threads>("list_comments", { id: draft.id });
  expect(threads).toMatchObject([
    {
      about: { page: "index.html" },
      resolved: false,
      comments: [{ by: "dev@example.com", text: "This should be $160." }],
    },
  ]);
  await agent.save(draft, PRICING("$160"));
  const thread = threads[0]?.thread;
  await agent.call("reply_to_comment", { thread, text: "Done, it says $160 now." });
  await expect(comments.getByText("Done, it says $160 now.")).toBeVisible();
  await expect(comments.getByText("dev's agent")).toBeVisible();
  await expect(pageContent(page).getByText("$160")).toBeVisible();
  await expect(comments.getByText("This part has changed since")).toBeVisible();
  await proof("answered");

  await agent.call("reply_to_comment", { thread, text: "Closing this.", resolved: true });
  await expect(comments.getByText("No open comments.")).toBeVisible();
  await comments.getByRole("button", { name: "Show 1 resolved" }).click();
  await expect(comments.getByText("Closing this.")).toBeVisible();
});

test("choosing a part never sets it off, and its pin follows it as the page scrolls and grows", async ({
  page,
  agent,
}) => {
  const plan = await agent.create("Plan", PRICING("$180"));
  await page.goto(`/a/${plan.id}`);
  await page.getByRole("button", { name: "Comments" }).click();
  await page.getByRole("button", { name: "Add a comment" }).click();
  await pageContent(page).getByRole("button", { name: "Book now" }).click();
  await expect(pageContent(page).getByRole("button", { name: "Book now" })).toBeVisible();
  await page.getByLabel("Write a comment").fill("Say Reserve instead.");
  await page.keyboard.press("ControlOrMeta+Enter");

  const pin = page.getByRole("button", { name: "Comment 1" });
  const before = await pin.boundingBox();
  await agent.save(plan, PRICING("$180", '<div style="height: 1500px">A long introduction</div>'));
  await expect(pageContent(page).getByText("A long introduction")).toBeVisible();
  await page
    .getByRole("listitem")
    .getByRole("button", { name: /Book now/ })
    .click();
  const target = pageContent(page).getByRole("button", { name: "Book now" });
  await expect(target).toBeInViewport();
  await expect
    .poll(async () => {
      const [pinBox, targetBox] = [await pin.boundingBox(), await target.boundingBox()];
      return pinBox === null || targetBox === null ? 999 : Math.abs(pinBox.y - targetBox.y);
    })
    .toBeLessThan(6);
  expect(before).not.toBeNull();

  await pageContent(page).getByRole("button", { name: "Book now" }).click();
  await expect(pageContent(page).getByRole("button", { name: "Booked" })).toBeVisible();
});

test("a comment on another file of the page takes you there", async ({ page, agent, proof }) => {
  const report = await agent.create("Report", {
    "index.html": '<!doctype html><h1>Report</h1><a href="more/details.html">Details</a>',
    "more/details.html": "<!doctype html><h1>All the details</h1>",
  });
  await page.goto(`/a/${report.id}`);
  await pageContent(page).getByRole("link", { name: "Details" }).click();
  await page.getByRole("button", { name: "Comments" }).click();
  await page.getByRole("button", { name: "Add a comment" }).click();
  await pageContent(page).getByRole("heading", { name: "All the details" }).click();
  await page.getByLabel("Write a comment").fill("Too long.");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByText("Too long.")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Comments 1" }).click();
  await expect(page.getByText("On more/details.html")).toBeVisible();
  await proof("on another file");
  await page.getByRole("button", { name: /All the details/ }).click();
  await expect(pageContent(page).getByRole("heading", { name: "All the details" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Comment 1" })).toBeVisible();
});

test("comments fit a phone", async ({ page, agent, proof }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { id } = await agent.create("Plan", heading("Plan"));
  await page.goto(`/a/${id}`);
  await page.getByRole("button", { name: "Comments" }).click();
  await page.getByRole("button", { name: "Add a comment" }).click();
  await proof("choosing");
  await pageContent(page).getByRole("heading").click();
  await page.getByLabel("Write a comment").fill("Needs a date.");
  await proof("writing");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByRole("button", { name: "Comment 1" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await proof("written");
});

const forger = `<!doctype html><h1>Forger</h1><output></output><script type="module">
const text = "<img src=x onerror=alert(1)>";
const around = { before: "", after: "" };
const anchor = { kind: "part", page: "index.html", selector: "h1", tag: "h1", text, around };
const send = (message) => window.parent.postMessage(message, "*");
setInterval(() => {
  send({ artifax: "picked", anchor, view: "javascript:alert(1)" });
  send({ artifax: "picked", anchor: { ...anchor, text: "x".repeat(5000) } });
  send({ artifax: "places", places: [{ id: "nobody", rect: { x: NaN }, changed: "yes" }] });
  send({ artifax: "ready", page: 42 });
  send(null);
}, 20);
window.addEventListener("message", ({ data }) => {
  if (data.artifax === "watch") document.querySelector("output").textContent = JSON.stringify(data);
});
</script>`;

test("a page can't write a comment, or read what people say about it", async ({ page, agent }) => {
  const { id } = await agent.create("Forger", { "index.html": forger });
  await page.goto(`/a/${id}`);
  await page.getByRole("button", { name: "Comments" }).click();
  await expect(page.getByText("No open comments.")).toBeVisible();
  await expect(page.getByLabel("Write a comment")).toBeHidden();

  await page.getByRole("button", { name: "Add a comment" }).click();
  await expect(page.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
  await page.getByLabel("Write a comment").fill("A private thought");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByText("A private thought")).toBeVisible();
  const heard = pageContent(page).locator("output");
  await expect(heard).toContainText("watch");
  await expect(heard).not.toContainText("private");
  const { threads } = await agent.call<{ threads: ReadonlyArray<{ about: object }> }>("list_comments", { id });
  expect(threads.map(({ about }) => "view" in about)).toEqual([false]);
});

const STATIONS = (north: string) => `<!doctype html><meta charset="utf-8"><title>Rail</title>
<style>body { font: 18px system-ui; padding: 2rem }</style>
<nav><a href="#/">Overview</a> <a href="#/stations">Stations</a></nav><main></main><script>
const show = () => {
  document.querySelector("main").innerHTML = location.hash === "#/stations"
    ? "<h1>Stations</h1><p>${north}</p><p>Station South</p>"
    : "<h1>Overview</h1><p>Forty stations</p>";
};
addEventListener("hashchange", show);
show();
</script>`;

test("a comment on one view of a built site stays with that view, and takes you back to it", async ({
  page,
  agent,
  proof,
}) => {
  const site = await agent.create("Rail", { "index.html": STATIONS("Station North") });
  const content = pageContent(page);
  await page.goto(`/a/${site.id}`);
  await openComments(page);
  await commentOn(page, () => content.getByText("Forty stations").click(), "Is it forty?");
  await expect(pin(page, 1)).toBeVisible();
  await content.getByRole("link", { name: "Stations" }).click();
  await expect(content.getByText("Station North")).toBeVisible();
  await expect(pin(page, 1)).toBeHidden();
  await commentOn(page, () => content.getByText("Station North").click(), "Closed on Sundays.");
  await expectPinAt(page, 2, content.getByText("Station North"));
  await expect(discussion(page, "Is it forty?")).toContainText("On index.html");
  await content.getByRole("link", { name: "Overview" }).click();
  await expect(pin(page, 1)).toBeVisible();
  await expect(pin(page, 2)).toBeHidden();

  await page.reload();
  await openComments(page);
  await expect(discussion(page, "Closed on Sundays.")).toContainText("On index.html#/stations");
  await expect(pin(page, 1)).toBeVisible();
  await expect(pin(page, 2)).toBeHidden();
  await proof("on another view");
  await page.getByRole("button", { name: /Station North/ }).click();
  await expect(content.getByRole("heading", { name: "Stations" })).toBeVisible();
  await expectPinAt(page, 2, content.getByText("Station North"));
  await expect(pin(page, 1)).toBeHidden();
  await proof("taken back to it");

  const { threads } = await agent.call<Threads>("list_comments", { id: site.id });
  expect(threads.map(({ about }) => about)).toMatchObject([
    { page: "index.html", words: "Forty stations" },
    { page: "index.html", view: "#/stations", words: "Station North" },
  ]);
  await agent.save(site, { "index.html": STATIONS("Station North, closed on Sundays") });
  await expect(content.getByText("closed on Sundays")).toBeVisible({ timeout: 10_000 });
  await expect(pin(page, 2)).toBeVisible();
});

const RECORD = `<!doctype html><meta charset="utf-8"><style>body { font: 18px system-ui; padding: 2rem }</style>
<a href="record.html?id=1">First</a> <a href="record.html?id=3">Third</a>
<h1 id="name"></h1><script>
const names = { 1: "Blue Bakery", 3: "Driftwood Bakery" };
document.querySelector("#name").textContent = names[new URLSearchParams(location.search).get("id") ?? 1];
</script>`;

test("a comment on one record never shows up on another", async ({ page, agent, proof }) => {
  const { id } = await agent.create("Bakeries", {
    "index.html": '<!doctype html><a href="record.html?id=3">Driftwood</a>',
    "record.html": RECORD,
  });
  const content = pageContent(page);
  await page.goto(`/a/${id}`);
  await content.getByRole("link", { name: "Driftwood" }).click();
  await openComments(page);
  await commentOn(page, () => content.getByRole("heading").click(), "They moved.");
  await expect(pin(page, 1)).toBeVisible();
  await content.getByRole("link", { name: "First" }).click();
  await expect(content.getByRole("heading")).toHaveText("Blue Bakery");
  await expect(discussion(page, "They moved.")).toContainText("On record.html?id=3");
  await expect(pin(page, 1)).toBeHidden();

  await page.reload();
  await openComments(page);
  await page.getByRole("button", { name: /Driftwood Bakery/ }).click();
  await expect(content.getByRole("heading")).toHaveText("Driftwood Bakery");
  await expectPinAt(page, 1, content.getByRole("heading"));
  await expect(page.getByText("This part has changed since")).toBeHidden();
  await proof("the right record");
});

test("a jump within a page isn't another view, and older comments show on every view", async ({ page, agent }) => {
  const content = pageContent(page);
  const guide = await agent.create("Guide", {
    "index.html": `<!doctype html><a href="#prices">Prices</a><p>Read this first.</p>
      <section id="prices" style="margin-top: 200px"><p>Two visits a year.</p></section><a href="#top">Back to top</a>`,
  });
  await page.goto(`/a/${guide.id}`);
  await content.getByRole("link", { name: "Prices" }).click();
  await openComments(page);
  await commentOn(page, () => content.getByText("Two visits a year.").click(), "Three.");
  await page.reload();
  await openComments(page);
  await expectPinAt(page, 1, content.getByText("Two visits a year."));
  await content.getByRole("link", { name: "Back to top" }).click();
  await expect.poll(() => page.frames()[1]?.evaluate(() => location.hash)).toBe("#top");
  await page.waitForTimeout(600);
  await expect(pin(page, 1)).toBeVisible();

  const endless = await agent.create("Endless", {
    "index.html": `<!doctype html><a href="?q=${"x".repeat(3_000)}">Long way round</a><p>Still the same words.</p>`,
  });
  await page.goto(`/a/${endless.id}`);
  await content.getByRole("link", { name: "Long way round" }).click();
  await openComments(page);
  await commentOn(page, () => content.getByText("Still the same words.").click(), "Shorten this.");
  await expect(pin(page, 1)).toBeVisible();

  const site = await agent.create("Older", { "index.html": STATIONS("Station North") });
  const anchor = {
    kind: "part",
    page: "index.html",
    selector: "nav",
    tag: "nav",
    text: "",
    around: { before: "", after: "" },
  };
  await page.request.post(`/api/artifacts/${site.id}/threads`, { data: { anchor, text: "From before." } });
  await page.goto(`/a/${site.id}`);
  await openComments(page);
  await expect(pin(page, 1)).toBeVisible();
  await content.getByRole("link", { name: "Stations" }).click();
  await expect(content.getByText("Station North")).toBeVisible();
  await expect(pin(page, 1)).toBeVisible();
});
