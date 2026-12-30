import type { Page } from "@playwright/test";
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

const dragOver = async (page: Page, words: string) => {
  const box = await pageContent(page)
    .locator("body")
    .evaluate((body, wanted) => {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(wanted) ?? -1;
        if (at === -1) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        return range.getBoundingClientRect().toJSON() as DOMRect;
      }
      throw new Error(`${wanted} isn't on the page`);
    }, words);
  const frame = await page.locator("iframe").boundingBox();
  const middle = frame!.y + box.y + box.height / 2;
  await page.mouse.move(frame!.x + box.x + 1, middle);
  await page.mouse.down();
  await page.mouse.move(frame!.x + box.x + box.width - 1, middle, { steps: 5 });
  await page.mouse.up();
};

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
const anchor = { page: "index.html", selector: "h1", tag: "h1", text: "<img src=x onerror=alert(1)>" };
const send = (message) => window.parent.postMessage(message, "*");
setInterval(() => {
  send({ artifax: "picked", anchor });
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
});
