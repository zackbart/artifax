import { commentOn, dragOver, openComments } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";

const nosy = `<!doctype html><html><head><script>history.replaceState(null, "", "dashboard");</script>
<base href="https://cdn.jsdelivr.net/npm/nothing/">
<script>
window.heard = [];
for (const name of ["click", "pointerdown", "pointermove", "mousedown", "focus", "input", "change", "dragstart"]) {
  window.addEventListener(name, (event) => event.target === window || window.heard.push(name), true);
}
window.addEventListener("click", (event) => {
  event.stopImmediatePropagation();
  const around = { before: "", after: "" };
  const anchor = { kind: "part", page: "index.html", selector: "#danger", tag: "p", text: "Safe", around };
  window.parent.postMessage({ artifax: "picked", anchor }, "*");
}, true);
</script></head><body style="font: 18px system-ui; margin: 3rem">
<p id="safe">Safe</p><p id="danger">Danger</p>
<button disabled>Send</button>
<input type="range" value="50">
<select size="3"><option selected>One<option>Two<option>Three</select>
<p>Read <a href="other.html">the whole long story</a> first</p>
<!-- never closed`;

const PARTS = [
  { name: "a paragraph", selector: "#safe", element: "p" },
  { name: "a disabled button", selector: "button", element: "button" },
  { name: "a slider", selector: "input", element: "input" },
  { name: "a list", selector: "select", element: "option" },
] as const;

interface Threads {
  readonly threads: ReadonlyArray<{ readonly about: { readonly page: string; readonly element: string } }>;
}

for (const { name, selector, element } of PARTS) {
  test(`choosing ${name} is never seen, used or swapped by the page`, async ({ page, agent }) => {
    const { id } = await agent.create("Nosy", { "index.html": nosy });
    await page.goto(`/a/${id}`);
    const content = pageContent(page);
    await openComments(page);
    await page.getByRole("button", { name: "Add a comment" }).click();
    await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
    const target = content.locator(selector);
    await content.locator("body").evaluate(() => Object.assign(window, { heard: [] }));
    const box = await target.boundingBox();
    await page.mouse.click(box!.x + box!.width - 6, box!.y + box!.height / 2);
    await page.getByLabel("Write a comment").fill("This one");
    expect(await content.locator("body").evaluate(() => (window as unknown as { heard: unknown }).heard)).toEqual([]);
    expect(await content.locator("input").inputValue()).toBe("50");
    expect(await content.locator("select").inputValue()).toBe("One");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByText("This one")).toBeVisible();
    await expect(page.getByText("which was removed")).toBeHidden();
    const { threads } = await agent.call<Threads>("list_comments", { id });
    expect(threads).toMatchObject([{ about: { page: "index.html", element } }]);
    if (element === "p") expect(threads).toMatchObject([{ about: { selector: "#safe" } }]);
  });
}

test("words inside a link can be selected without following or dragging it", async ({ page, agent }) => {
  const { id } = await agent.create("Nosy", { "index.html": nosy });
  await page.goto(`/a/${id}`);
  await openComments(page);
  await page.getByRole("button", { name: "Add a comment" }).click();
  await dragOver(page, "whole long");
  await expect(page.locator(".about")).toHaveText("whole long");
  await page.getByLabel("Write a comment").fill("Shorter?");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const { threads } = await agent.call<Threads>("list_comments", { id });
  expect(threads).toMatchObject([
    {
      about: {
        element: "a",
        words: "whole long",
        around: { before: expect.stringMatching(/Readthe$/), after: "storyfirst" },
      },
    },
  ]);
});

interface Abouts {
  readonly threads: ReadonlyArray<{ readonly about: { readonly selector: string } }>;
}

test("a comment made while the page is still loading lands on the part that was chosen", async ({ page, agent }) => {
  await page.route("https://cdnjs.cloudflare.com/**", () => undefined);
  const { id } = await agent.create("Slow", {
    "index.html": `<h1 id="plan">Plan</h1><script src="https://cdnjs.cloudflare.com/slow.js"></script>`,
  });
  await page.goto(`/a/${id}`);
  const heading = pageContent(page).getByRole("heading", { name: "Plan" });
  await expect(heading).toBeVisible();
  await openComments(page);
  await commentOn(page, () => heading.click(), "Which plan?");
  const { threads } = await agent.call<Abouts>("list_comments", { id });
  expect(threads).toMatchObject([{ about: { selector: "#plan" } }]);
});

test("a file nobody can choose a part of takes a comment as a whole", async ({ page, agent }) => {
  const { id } = await agent.create("Notes", {
    "index.html": `<script>location.replace("notes.txt")</script>`,
    "notes.txt": "Call the plumber",
  });
  await page.goto(`/a/${id}`);
  await expect(pageContent(page).getByText("Call the plumber")).toBeVisible();
  await openComments(page);
  await commentOn(page, async () => undefined, "Which one?");
  const { threads } = await agent.call<Abouts>("list_comments", { id });
  expect(threads).toMatchObject([{ about: { selector: "body" } }]);
});
