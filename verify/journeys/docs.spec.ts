import type { Locator, Page } from "@playwright/test";
import type { Saved } from "../agent.ts";
import { commentOn, discussion, dragOver, openComments, pin } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { springPlan } from "../samples.ts";

interface Read {
  readonly title: string;
  readonly save: number;
  readonly files: ReadonlyArray<{ readonly path: string; readonly text?: string }>;
}

type Call = (name: string, args: Record<string, unknown>) => Promise<Read>;

const reader = (call: Call, id: string) => async () => {
  const { files } = await call("read_artifact", { id, paths: ["doc.md"] });
  return files.find(({ path }) => path === "doc.md")?.text;
};

const text = (page: Page) => pageContent(page).getByRole("textbox", { name: "Doc" });
const format = (page: Page, name: string) =>
  pageContent(page).getByRole("toolbar").getByRole("button", { name, exact: true });
const choice = (page: Page, name: string) =>
  pageContent(page).getByRole("listbox", { name: "Add something" }).getByRole("option", { name, exact: true });
const notice = (page: Page) => pageContent(page).getByRole("status");
const isSaved = (page: Page) => expect(page.locator(".bar .status")).toContainText("Updated");

const edit = (id: string, find: string, replace: string) => ({ id, path: "doc.md", edits: [{ find, replace }] });

const expectBoxesBesideWords = async (inside: Locator) => {
  const row = inside.getByRole("listitem").filter({ hasText: "Call last year" });
  const box = await row.getByRole("checkbox").boundingBox();
  const words = await row.getByRole("paragraph").boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(words!.y);
  expect(box!.y + box!.height).toBeLessThanOrEqual(words!.y + words!.height);
  expect(box!.x + box!.width).toBeLessThan(words!.x);
};

const openDoc = async (page: Page, { id }: Pick<Saved, "id">) => {
  await page.goto(`/a/${id}`);
  await expect(text(page)).toBeVisible();
};

test("someone starts a doc, writes it, and an agent reads plain Markdown", async ({ page, agent, proof }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New doc" }).click();
  await page.waitForURL(/\/a\//);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  const title = pageContent(page).getByRole("textbox", { name: "Title" });
  await expect(title).toBeFocused();
  await proof("blank");
  await page.keyboard.type("Spring plan");
  await page.keyboard.press("Enter");
  await expect(text(page)).toBeFocused();
  await page.keyboard.type("We start in March with two crews.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/head");
  await expect(choice(page, "Heading")).toBeVisible();
  await proof("slash menu");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Next steps");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[ ] Book two crews");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Call last year's customers");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Costs **$180** a visit, see snake_case_name.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/table");
  await page.keyboard.press("Enter");
  for (const words of ["When", "What", "Who", "March 1", "First visit", "Sam"]) {
    await page.keyboard.type(words);
    await page.keyboard.press("Tab");
  }
  await format(page, "Delete the row").click();
  await expect.poll(reader(agent.call as Call, id)).toBe(`We start in March with two crews.

## Next steps

- [ ] Book two crews
- [ ] Call last year's customers

Costs **$180** a visit, see snake_case_name.

| When | What | Who |
| - | - | - |
| March 1 | First visit | Sam |
`);
  await isSaved(page);
  await expect(page.locator(".bar h1")).toHaveText("Spring plan");
  await proof("written");
  await page.reload();
  await expect(text(page).getByRole("cell", { name: "First visit" })).toBeVisible();
  await expect(text(page).locator("strong")).toHaveText("$180");
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Spring plan/ })).toContainText("Doc");
});

test("ticking one box in an agent's doc changes one letter of the file", async ({ page, agent, proof }) => {
  const doc = await agent.create("Spring plan", springPlan);
  await openDoc(page, doc);
  await expectBoxesBesideWords(text(page));
  await proof("open");
  await text(page).getByRole("listitem").filter({ hasText: "Call last year" }).getByRole("checkbox").check();
  await expect
    .poll(reader(agent.call as Call, doc.id))
    .toBe(springPlan["doc.md"].replace("- [ ] Call last", "- [x] Call last"));
  await text(page).getByText("If it rains").click();
  await format(page, "Undo").click();
  await expect.poll(reader(agent.call as Call, doc.id)).toBe(springPlan["doc.md"]);
});

test("an agent changes a doc while someone is typing, and both stay", async ({ page, agentNamed, proof }) => {
  const agent = agentNamed("sam@example.com");
  const doc = await agent.create("Spring plan", springPlan);
  await openDoc(page, doc);
  await text(page).getByText("We will run two crews").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Rain or shine.", { delay: 20 });
  await agent.call("edit_artifact", edit(doc.id, "from **$180**", "from **$200**"));
  await page.keyboard.type(" We mean it.", { delay: 60 });
  await expect(text(page)).toContainText("Two visits a year, from $200");
  await page.keyboard.type(" Really.");
  await expect(notice(page)).toContainText("sam changed this doc.");
  await proof("both changes");
  const now = springPlan["doc.md"]
    .replace("customers.\n", "customers. Rain or shine. We mean it. Really.\n")
    .replace("$180", "$200");
  await expect.poll(reader(agent.call as Call, doc.id)).toBe(now);

  await notice(page).getByRole("button", { name: "Undo their change" }).click();
  await expect(text(page)).toContainText("Two visits a year, from $180");
  await expect.poll(reader(agent.call as Call, doc.id)).toBe(now.replace("$200", "$180"));
});

for (const { keep, expected } of [
  { keep: "Keep mine", expected: "Photos after *every* visit, sent the same day by me" },
  { keep: "Use theirs", expected: "Photos within a week" },
]) {
  test(`two people change the same line, and one chooses "${keep}"`, async ({ page, agent, appErrors, proof }) => {
    const doc = await agent.create("Spring plan", springPlan);
    await openDoc(page, doc);
    await page.route("**/api/artifacts/*", (route) => route.abort());
    await agent.call(
      "edit_artifact",
      edit(doc.id, "Photos after *every* visit, sent the same day", "Photos within a week"),
    );
    await text(page).getByText("sent the same day").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" by me");
    await expect(notice(page)).toContainText("changed the same part you did");
    await proof("which one");
    await notice(page).getByRole("button", { name: keep }).click();
    await expect(notice(page)).toBeHidden();
    await expect
      .poll(reader(agent.call as Call, doc.id))
      .toBe(springPlan["doc.md"].replace("Photos after *every* visit, sent the same day", expected));
    await page.unrouteAll();
    appErrors.length = 0;
  });
}

test("words keep trying to save when the connection drops", async ({ page, agent, appErrors, proof }) => {
  const doc = await agent.create("Spring plan", { "doc.md": "Hello\n" });
  await openDoc(page, doc);
  await page.route("**/doc", (route) => route.abort());
  await text(page).getByText("Hello").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" there");
  await expect(page.getByText("Not saved yet. Trying again.")).toBeVisible();
  await proof("not saved");
  await page.unrouteAll();
  await isSaved(page);
  expect(await reader(agent.call as Call, doc.id)()).toBe("Hello there\n");
  appErrors.length = 0;
});

test("nobody is asked to choose between their own words when the reply to a save is lost", async ({
  page,
  agent,
  appErrors,
}) => {
  const doc = await agent.create("Spring plan", { "doc.md": "Hello\n" });
  await openDoc(page, doc);
  await page.route(
    "**/doc",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await text(page).getByText("Hello").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" there");
  await expect.poll(reader(agent.call as Call, doc.id)).toBe("Hello there\n");
  await page.keyboard.type(" friend");
  await expect.poll(reader(agent.call as Call, doc.id), { timeout: 10_000 }).toBe("Hello there friend\n");
  await expect(notice(page)).toBeHidden();
  await isSaved(page);
  appErrors.length = 0;
});

test("someone adds a picture, a link and pasted Markdown", async ({ page, agent, proof }) => {
  const doc = await agent.create("Spring plan", { "doc.md": "See the roof\n" });
  await openDoc(page, doc);
  await text(page)
    .getByText("See the roof")
    .dblclick({ position: { x: 80, y: 10 } });
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("example.com/roof");
  await page.keyboard.press("Enter");
  await expect(text(page).getByRole("link")).toHaveAttribute("href", "https://example.com/roof");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const chooser = page.waitForEvent("filechooser");
  await format(page, "Picture").click();
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 120 } });
  await (await chooser).setFiles({ name: "The Roof.png", mimeType: "image/png", buffer: png });
  await expect(text(page).getByRole("img", { name: "The Roof" })).toBeVisible();
  expect(
    await text(page)
      .getByRole("img")
      .evaluate((picture) => (picture as HTMLImageElement).naturalWidth),
  ).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await text(page).evaluate((place) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "## Pasted\n\n- one\n- two");
    place.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(text(page).getByRole("heading", { name: "Pasted" })).toBeVisible();
  await expect
    .poll(reader(agent.call as Call, doc.id))
    .toMatch(
      /^See the \[roof\]\(https:\/\/example\.com\/roof\)\n\n!\[The Roof\]\(images\/the-roof-\w+\.png\)\n\n## Pasted\n\n- one\n- two\n$/,
    );
  await proof("picture and link");
});

test("a comment on a doc stays with its words while people write", async ({ page, agent, proof }) => {
  const doc = await agent.create("Spring plan", springPlan);
  await openDoc(page, doc);
  await openComments(page);
  await commentOn(page, () => dragOver(page, "roofs steeper"), "How do we measure that?");
  await expect(pin(page, 1)).toBeVisible();
  await text(page).getByText("We will run two crews").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Then we call everyone else.");
  await isSaved(page);
  await expect(pin(page, 1)).toBeVisible();
  await expect(discussion(page, "How do we measure")).not.toContainText("changed since");
  await proof("comment");
  const { threads } = await agent.call<{ threads: ReadonlyArray<unknown> }>("list_comments", { id: doc.id });
  expect(threads).toMatchObject([{ about: { page: "doc.md", words: "roofs steeper" } }]);
});

test("a doc works on a phone, and people outside only read it", async ({ page, agent, proof }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const doc = await agent.create("Spring plan", springPlan);
  await openDoc(page, doc);
  const overflow = () =>
    pageContent(page)
      .locator("html")
      .evaluate((root) => root.scrollWidth - root.clientWidth);
  expect(await overflow()).toBe(0);
  await text(page).getByText("We will run two crews").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(choice(page, "Checklist")).toBeVisible();
  await proof("phone");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await isSaved(page);

  await page.request.put(`/api/artifacts/${doc.id}/public`, { data: { isPublic: true } });
  const { publicLink } = await (await page.request.get(`/api/artifacts/${doc.id}`)).json();
  await page.goto(publicLink);
  await expect(page.getByRole("heading", { name: "What we decided" })).toBeVisible();
  await expect(page.locator("[contenteditable]")).toHaveCount(0);
  await expect(page.getByRole("img", { name: "The logo" })).toBeVisible();
  await expectBoxesBesideWords(page.getByRole("article"));
  await proof("outside");
});

test("an agent sees a doc the way people do", async ({ agent }) => {
  const doc = await agent.create("Spring plan", springPlan);
  const { pictures, problems, shown } = await agent.look({ id: doc.id });
  expect(problems).toEqual([]);
  expect(pictures.length).toBeGreaterThan(0);
  expect(shown).toContain("1000 wide");
});
