import { expect, pageContent, test } from "../fixtures.ts";
import { eavesdrop, heading, homePages, launchPlan, pitch, springPlan } from "../samples.ts";

test("a page an agent saves shows up in the list and works when opened", async ({ page, agent, proof }) => {
  await agent.create("Launch plan", launchPlan);
  await page.goto("/");
  await proof("list");
  await page.getByRole("link", { name: /Launch plan/ }).click();

  const content = pageContent(page);
  await expect(content.getByText("Steps: draft, review, send")).toBeVisible();
  await expect(content.locator("body")).toHaveCSS("color", "rgb(20, 60, 40)");
  await content.getByRole("button").click();
  await expect(content.getByRole("button")).toHaveText("Clicked 1 times");
  await expect(page).toHaveTitle("Launch plan");
  await proof("open page");
});

test("the list puts the newest change first", async ({ page, agent }) => {
  const older = await agent.create("Pricing", heading("Pricing"));
  await agent.create("Onboarding", heading("Onboarding"));
  const rows = page.locator(".cards").last().getByRole("listitem");
  await page.goto("/");
  await expect(rows.first()).toContainText("Onboarding");

  await agent.save(older, heading("New pricing"));
  await page.reload();
  await expect(rows.first()).toContainText("Pricing");
});

test("each card says what type of thing it is", async ({ page, agent, proof }) => {
  const made = [
    { title: "Launch plan", type: "Page", files: launchPlan },
    { title: "Eavesdrop", type: "Brand kit", files: eavesdrop },
    { title: "Home pages", type: "Design board", files: homePages },
    { title: "Spring pitch", type: "Slides", files: pitch },
    { title: "Spring plan", type: "Doc", files: springPlan },
  ];
  for (const { title, files } of made) await agent.create(title, files);
  await page.goto("/");
  for (const { title, type } of made) {
    await expect(page.getByRole("link", { name: title }).first().getByText(type, { exact: true })).toBeVisible();
  }
  await proof("cards");
  await page.emulateMedia({ colorScheme: "dark" });
  await proof("dark cards");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: "light" });
  await proof("phone cards");
});

test("a wrong link says so and leads back to the list", async ({ page, appErrors, proof }) => {
  await page.goto("/a/nothing-here");
  await expect(page.getByText("This page was deleted, or the link is wrong.")).toBeVisible();
  await proof("missing");
  await page.getByRole("link", { name: "See all pages" }).click();
  await expect(page.getByRole("heading", { name: "artifax" })).toBeVisible();
  expect(appErrors.splice(0)).toEqual([expect.stringContaining("404")]);
});
