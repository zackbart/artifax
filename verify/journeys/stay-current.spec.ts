import { expect, pageContent, test } from "../fixtures.ts";
import { heading } from "../samples.ts";

test("an open page nobody is using updates itself", async ({ page, agent }) => {
  const first = await agent.create("Plan", heading("First draft"));
  await page.goto(`/a/${first.id}`);
  await expect(pageContent(page).getByRole("heading")).toHaveText("First draft");
  await agent.save(first, heading("Second draft"));
  await expect(pageContent(page).getByRole("heading")).toHaveText("Second draft");
});

test("a page someone is typing in waits for them", async ({ page, agent, proof }) => {
  const first = await agent.create("Plan", heading("First draft"));
  await page.goto(`/a/${first.id}`);
  const note = pageContent(page).getByLabel("Note");
  await note.click();
  await note.fill("half a thought");

  await agent.save(first, heading("Second draft"));
  const button = page.getByRole("button", { name: "Show the new version" });
  await expect(button).toBeVisible();
  await expect(note).toHaveValue("half a thought");
  await proof("new version waiting");

  await button.click();
  await expect(pageContent(page).getByRole("heading")).toHaveText("Second draft");
  await expect(button).toBeHidden();
});

test("a page deleted while open says so", async ({ page, agent, appErrors }) => {
  const plan = await agent.create("Plan", heading("Plan"));
  await page.goto(`/a/${plan.id}`);
  await expect(pageContent(page).getByRole("heading")).toHaveText("Plan");
  await agent.remove(plan);
  await expect(page.getByText("This page was deleted, or the link is wrong.")).toBeVisible();
  await page.waitForTimeout(9_000);
  const errors = appErrors.splice(0);
  expect(errors.filter((error) => !error.includes("404"))).toEqual([]);
  expect(errors.length).toBeLessThanOrEqual(2);
});
