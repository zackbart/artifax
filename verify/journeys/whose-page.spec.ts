import { expect, pageContent, test } from "../fixtures.ts";
import { heading } from "../samples.ts";

test("the list opens on your own pages, with everyone's one click away", async ({ page, agent, agentNamed, proof }) => {
  await agent.create("My plan", heading("My plan"));
  const theirs = await agentNamed("bob@example.com").create("Bob's pricing", heading("Bob's pricing"));
  await page.goto("/");
  await expect(page.getByRole("link", { name: /My plan/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Bob's pricing/ })).toBeHidden();
  await proof("mine");

  await page.getByRole("tab", { name: "Everyone" }).click();
  await expect(page.getByRole("link", { name: /Bob's pricing/ })).toContainText("bob");
  await proof("everyone");
  await page.reload();
  await expect(page.getByRole("tab", { name: "Everyone" })).toHaveAttribute("aria-selected", "true");

  await agent.save(theirs, heading("A teammate's fix"));
  await page.getByRole("link", { name: /Bob's pricing/ }).click();
  await expect(pageContent(page).getByRole("heading")).toHaveText("A teammate's fix");
  await expect(page.getByText("Created by bob")).toBeVisible();
  await expect(page.getByText(/^Updated .* by dev$/)).toBeVisible();
  await proof("edited by a teammate");
});
