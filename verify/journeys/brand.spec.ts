import { commentOn, openComments, pin } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { eavesdrop, harbor, springPlan } from "../samples.ts";

test("someone opens a brand kit and copies a color", async ({ page, agent, proof }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.route("https://fonts.googleapis.com/**", () => new Promise(() => {}));
  const { id } = await agent.create("Eavesdrop", eavesdrop);
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Eavesdrop/ })).toContainText("Brand kit");
  await page.goto(`/a/${id}`);
  const kit = pageContent(page);
  await expect(kit.getByRole("img", { name: "On dark" })).toBeVisible();
  expect(await kit.locator(".first").evaluate((place) => getComputedStyle(place).backgroundColor)).toBe(
    "rgb(29, 59, 46)",
  );
  await proof("top");

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await kit.getByRole("button", { name: "Copy #b5622d" }).click();
  await expect(kit.getByText("Copied #b5622d")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("#b5622d");
  await proof("copied");
  await kit.getByRole("heading", { name: "Rules" }).scrollIntoViewIfNeeded();
  await proof("the-rest");

  const file = page.context().waitForEvent("page");
  await kit.getByRole("link", { name: "Open the file" }).first().click();
  expect(new URL((await file).url()).pathname).toMatch(/\/logos\/light\.svg$/);
});

test("people comment on a color, and a brand kit fits a phone", async ({ page, agent, proof }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { id } = await agent.create("Eavesdrop", eavesdrop);
  await page.goto(`/a/${id}`);
  const kit = pageContent(page);
  await expect(kit.getByRole("heading", { name: "Eavesdrop", level: 1 })).toBeVisible();
  const overflow = await kit.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth);
  expect(overflow).toBe(0);
  await proof("phone");
  await openComments(page);
  await commentOn(page, () => kit.locator("#color-copper .swatch").click(), "Too close to the old one.");
  await kit.locator("#color-copper").scrollIntoViewIfNeeded();
  await expect(pin(page, 1)).toBeVisible();
  const { threads } = await agent.call<{ threads: unknown }>("list_comments", { id });
  expect(threads).toMatchObject([{ about: { selector: "#color-copper > div" } }]);
});

test("words artifax wrote from a brand kit are left to an agent", async ({ page, agent, proof }) => {
  const { id } = await agent.create("Eavesdrop", eavesdrop);
  await page.goto(`/a/${id}`);
  await page.getByRole("button", { name: "Edit" }).click();
  await pageContent(page).getByText("Gutter cleaning for old houses").click();
  await expect(page.getByRole("complementary", { name: "Edit" })).toContainText("comment");
  await proof("not-by-hand");
});

test("someone picks a brand kit on a doc, switches brands, and sees live brand edits without reloading", async ({
  page,
  agent,
  proof,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("https://fonts.googleapis.com/**", () => new Promise(() => {}));
  const kit = await agent.create("Cedar", eavesdrop);
  await agent.create("Harbor", harbor);
  const doc = await agent.create("Spring plan", {
    ...springPlan,
    "doc.md": `![Brand mark](_brand/logos/dark.svg)\n\n${springPlan["doc.md"]}`,
  });

  let brandCssFetches = 0;
  page.on("request", (request) => {
    if (request.url().includes("/_brand/brand.css")) brandCssFetches += 1;
  });

  await page.goto(`/a/${doc.id}`);
  const inside = pageContent(page);
  const editor = inside.getByRole("textbox", { name: "Doc" });
  await expect(editor).toBeVisible();
  expect(await inside.locator("html").evaluate((root) => getComputedStyle(root).backgroundColor)).toBe(
    "rgb(255, 255, 255)",
  );

  await editor.click();
  await page.keyboard.type("Still typing here. ");

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Brand kit" }).click();
  const panel = page.getByRole("complementary", { name: "Brand kit" });
  await expect(panel.getByRole("button", { name: "Cedar" })).toBeVisible();
  await panel.getByRole("button", { name: "Cedar" }).click();

  await expect
    .poll(() => inside.locator("html").evaluate((root) => getComputedStyle(root).backgroundColor))
    .toBe("rgb(247, 244, 236)");
  await expect(editor).toContainText("Still typing here.");
  await expect(page.locator(".bar").getByRole("button", { name: "Cedar" })).toBeVisible();
  const cedarLogoSrc = await inside.getByRole("img", { name: "Brand mark" }).getAttribute("src");
  await proof("doc-cedar");

  const fetchesAfterPick = brandCssFetches;
  await page.waitForTimeout(5_000);
  expect(brandCssFetches).toBe(fetchesAfterPick);

  await panel.getByRole("button", { name: "Harbor" }).click();
  await expect
    .poll(() => inside.locator("html").evaluate((root) => getComputedStyle(root).backgroundColor))
    .toBe("rgb(18, 34, 48)");
  await expect(inside.locator("html")).toHaveCSS("color", "rgb(237, 242, 247)");
  await expect.poll(() => inside.getByRole("img", { name: "Brand mark" }).getAttribute("src")).not.toBe(cedarLogoSrc);
  await proof("doc-harbor");

  await panel.getByRole("button", { name: "Cedar" }).click();
  await expect
    .poll(() => inside.locator("html").evaluate((root) => getComputedStyle(root).backgroundColor))
    .toBe("rgb(247, 244, 236)");

  await agent.save(kit, {
    "brand.json": JSON.stringify({
      colors: [
        { name: "Paper", value: "#efe7d6", role: "background" },
        { name: "Ink", value: "#1d2b24", role: "text" },
        { name: "Copper", value: "#b5622d", role: "accent" },
      ],
    }),
  });
  await expect
    .poll(() => inside.locator("html").evaluate((root) => getComputedStyle(root).backgroundColor))
    .toBe("rgb(239, 231, 214)");
  await proof("doc-live-update");

  await panel.getByRole("button", { name: /None/ }).click();
  await expect
    .poll(() => inside.locator("html").evaluate((root) => getComputedStyle(root).backgroundColor))
    .toBe("rgb(255, 255, 255)");
  await expect(page.locator(".bar").getByRole("button", { name: "Cedar" })).toHaveCount(0);
});

test("a page linked to a brand kit updates live when switched or edited, and fits a phone", async ({
  page,
  agent,
  proof,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("https://fonts.googleapis.com/**", () => new Promise(() => {}));
  const kit = await agent.create("Birch", eavesdrop);
  const slate = await agent.create("Slate", harbor);
  const branded = await agent.call<{ id: string }>("create_artifact", {
    title: "Spring offer",
    brandId: kit.id,
    files: [
      {
        path: "index.html",
        text: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>body{margin:0;padding:48px;background:var(--brand-background,#fff);color:var(--brand-text,#111);font-family:var(--brand-font-body,system-ui)}
h1{font-family:var(--brand-font-heading,inherit);margin:24px 0 12px}
.cta{display:inline-block;padding:12px 20px;border-radius:8px;background:var(--brand-accent,#111);color:var(--brand-background,#fff);text-decoration:none}</style>
<img src="_brand/logos/dark.svg" alt="Brand logo" width="180"><h1>Clean gutters by April</h1><a class="cta" href="#">Book now</a>`,
      },
    ],
  });

  await page.goto(`/a/${branded.id}`);
  const inside = pageContent(page);
  await expect(inside.getByRole("heading", { name: "Clean gutters by April" })).toBeVisible();
  await expect
    .poll(() => inside.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor))
    .toBe("rgb(247, 244, 236)");
  await proof("page-birch");

  await page.locator(".bar").getByRole("button", { name: "Birch" }).click();
  await page.getByRole("complementary", { name: "Brand kit" }).getByRole("button", { name: "Slate" }).click();
  await expect
    .poll(() =>
      pageContent(page)
        .locator("body")
        .evaluate((body) => getComputedStyle(body).backgroundColor),
    )
    .toBe("rgb(18, 34, 48)");
  await proof("page-slate");

  await agent.save(slate, {
    "brand.json": JSON.stringify({
      colors: [
        { name: "Deep", value: "#1e3a5f", role: "background" },
        { name: "Fog", value: "#edf2f7", role: "text" },
        { name: "Signal", value: "#e07a3f", role: "accent" },
      ],
      logos: [{ name: "Main", file: "logos/dark.svg" }],
    }),
  });
  await expect
    .poll(() =>
      pageContent(page)
        .locator("body")
        .evaluate((body) => getComputedStyle(body).backgroundColor),
    )
    .toBe("rgb(30, 58, 95)");
  await proof("page-live-update");

  await page.setViewportSize({ width: 360, height: 740 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await proof("page-phone");
});

test("a brand kit change that arrives during a hand edit still applies once the edit saves", async ({
  page,
  agent,
}) => {
  await page.route("https://fonts.googleapis.com/**", () => new Promise(() => {}));
  const kit = await agent.create("Maple", eavesdrop);
  const branded = await agent.call<{ id: string }>("create_artifact", {
    title: "Hand edit check",
    brandId: kit.id,
    files: [
      {
        path: "index.html",
        text: `<!doctype html><meta charset="utf-8"><style>body{background:var(--brand-background,#fff)}</style><h1>Spring offer</h1>`,
      },
    ],
  });

  await page.goto(`/a/${branded.id}`);
  await expect
    .poll(() =>
      pageContent(page)
        .locator("body")
        .evaluate((body) => getComputedStyle(body).backgroundColor),
    )
    .toBe("rgb(247, 244, 236)");

  await page.getByRole("button", { name: "Edit" }).click();
  await pageContent(page).getByRole("heading", { name: "Spring offer" }).click();
  const field = page.getByRole("textbox", { name: "New words" });
  await expect(field).toBeVisible();

  await agent.save(kit, {
    "brand.json": JSON.stringify({
      colors: [{ name: "Paper", value: "#dce8df", role: "background" }],
    }),
  });
  await expect(page.locator(".bar .status")).toContainText("Finish here to see it");

  await field.fill("Autumn offer");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(pageContent(page).getByRole("heading", { name: "Autumn offer" })).toBeVisible();
  await expect(pageContent(page).locator("body")).toHaveCSS("background-color", "rgb(220, 232, 223)");
});
