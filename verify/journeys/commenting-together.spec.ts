import { commentOn, discussion, openComments, pin } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { heading } from "../samples.ts";

interface Threads {
  readonly threads: ReadonlyArray<{ readonly thread: string }>;
}

test("words you haven't sent survive replies, a failed send and someone else resolving", async ({
  page,
  agent,
  agentNamed,
  proof,
  appErrors,
}) => {
  const bob = agentNamed("bob@example.com");
  const { id } = await agent.create("Plan", heading("Plan"));
  await page.goto(`/a/${id}`);
  await openComments(page);
  await commentOn(page, () => pageContent(page).getByRole("heading").click(), "Needs a date");
  const { threads } = await bob.call<Threads>("list_comments", { id });
  const thread = threads[0]?.thread;
  const field = page.getByLabel("Reply");
  await field.fill("I was thinking May");

  await page.route("**/comments", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Your words are still here");
  await bob.call("reply_to_comment", { thread, text: "How about April?" });
  await expect(page.getByText("How about April?")).toBeVisible();
  await expect(field).toHaveValue("I was thinking May");
  await expect(page.getByRole("alert")).toBeVisible();

  await bob.call("reply_to_comment", { thread, text: "Went with April", resolved: true });
  await expect(page.getByText("Resolved. Replying opens it again.")).toBeVisible();
  await expect(field).toHaveValue("I was thinking May");
  await proof("resolved while writing");
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(discussion(page, "Needs a date").getByRole("article")).toHaveCount(4);
  await expect(field).toHaveValue("");
  await expect(page.getByRole("button", { name: "Resolve" })).toBeVisible();
  appErrors.length = 0;
});

test("a comment being sent can't be cancelled, and Resolve only goes once", async ({ page, agent }) => {
  const { id } = await agent.create("Plan", heading("Plan"));
  await page.goto(`/a/${id}`);
  await openComments(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/threads", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Add a comment" }).click();
  await pageContent(page).getByRole("heading").click();
  await page.getByLabel("Write a comment").fill("Needs a date");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeDisabled();
  release();
  await expect(discussion(page, "Needs a date")).toBeVisible();

  let sent = 0;
  await page.route("**/resolved", async (route) => {
    sent += 1;
    await route.continue();
  });
  await page.getByRole("button", { name: "Resolve" }).dblclick();
  await expect(page.getByText("No open comments.")).toBeVisible();
  expect(sent).toBe(1);
});

test("a new version waits while you write, and keeps you on the file you're reading", async ({ page, agent }) => {
  const files = (title: string) => ({
    "index.html": '<!doctype html><h1>Report</h1><a href="details.html">Details</a>',
    "details.html": `<!doctype html><h1>${title}</h1>`,
  });
  const report = await agent.create("Report", files("Details"));
  await page.goto(`/a/${report.id}`);
  const content = pageContent(page);
  await openComments(page);
  await commentOn(page, () => content.getByRole("heading").click(), "Hello");
  await content.locator("a").evaluate((link) => (link as HTMLAnchorElement).click());
  await expect(content.getByRole("heading", { name: "Details" })).toBeVisible();
  await page.getByRole("button", { name: "Add a comment" }).click();
  await content.getByRole("heading").click();
  await page.getByLabel("Write a comment").fill("Say more");
  await agent.save(report, files("All the details"));
  await expect(page.getByText("There's a new version. Finish here to see it.")).toBeVisible();
  await expect(content.getByRole("heading", { name: "Details", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(content.getByRole("heading", { name: "All the details" })).toBeVisible();
});

test("the keyboard can start, leave and choose, and a pin brings up its comment", async ({ page, agent }) => {
  const parts = Array.from({ length: 12 }, (_, index) => `<p style="margin: 2rem 4rem">Part ${index + 1}.</p>`);
  const { id } = await agent.create("Parts", { "index.html": `<!doctype html>${parts.join("")}` });
  await page.goto(`/a/${id}`);
  const content = pageContent(page);
  await openComments(page);
  for (const part of [1, 2, 3, 4, 5, 6, 7, 8]) {
    await commentOn(page, () => content.getByText(`Part ${part}.`).click(), `About ${part}\n\nAnd\nsome\nmore`);
  }
  await expect(discussion(page, "About 1")).not.toBeInViewport();
  await pin(page, 1).click();
  await expect(discussion(page, "About 1").getByLabel("Reply")).toBeInViewport();

  await page.getByRole("button", { name: "Add a comment" }).press("Enter");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await discussion(page, "About 2").getByRole("button").first().click();
  await expect(page.getByText("Click any part of the page")).toBeHidden();
  await page.getByRole("button", { name: "Add a comment" }).press("Enter");
  await content.getByText("Part 9.").click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Write a comment")).toBeHidden();
});
