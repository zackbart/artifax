import { expect, pageContent, test } from "../fixtures.ts";
import { heading, launchPlan } from "../samples.ts";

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

test("the list puts the newest change first and says who made it", async ({ page, agent, agentNamed }) => {
  const older = await agent.create("Pricing", heading("Pricing"));
  await agent.create("Onboarding", heading("Onboarding"));
  await page.goto("/");
  await expect(page.getByRole("link").first()).toContainText("Onboarding");

  await agentNamed("bob@example.com").save(older, heading("New pricing"));
  await page.reload();
  await expect(page.getByRole("link").first()).toContainText("Pricing");
  await expect(page.getByRole("link").first()).toContainText("bob@example.com");
});

test("a wrong link says so and leads back to the list", async ({ page, appErrors, proof }) => {
  await page.goto("/a/nothing-here");
  await expect(page.getByText("This page was deleted, or the link is wrong.")).toBeVisible();
  await proof("missing");
  await page.getByRole("link", { name: "See all pages" }).click();
  await expect(page.getByRole("heading", { name: "artifax" })).toBeVisible();
  expect(appErrors.splice(0)).toEqual([expect.stringContaining("404")]);
});
