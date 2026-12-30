import { expect, pageContent, test } from "../fixtures.ts";
import { eavesdrop, heading, homePages, launchPlan, pitch, springPlan } from "../samples.ts";

const SCREENS = [
  { name: "light", width: 1280, height: 800, colorScheme: "light" as const },
  { name: "dark", width: 1280, height: 800, colorScheme: "dark" as const },
  { name: "phone", width: 360, height: 740, colorScheme: "light" as const },
];

test("someone finds a teammate's work by words inside it, opens it and comes back to the search", async ({
  page,
  agent,
  agentNamed,
  proof,
}) => {
  const bob = agentNamed("bob@example.com");
  const doc = await bob.create("Spring crews", springPlan);
  await bob.create("Pitch for spring", pitch);
  await agent.create("Eavesdrop brand", eavesdrop);
  await agent.create("Home page directions", homePages);

  await page.goto("/");
  const box = page.getByRole("searchbox");
  await box.fill("ladders");
  const results = page.getByRole("list").getByRole("link");
  await expect(results).toHaveCount(1);
  await expect(results).toContainText("Spring crews");
  await expect(results.locator("mark")).toHaveText(["ladders"]);
  await expect(page.getByText("1 found")).toBeVisible();

  await results.click();
  await expect(pageContent(page).getByText("Order new ladders")).toBeVisible();
  await page.goBack();
  await expect(box).toHaveValue("ladders");
  await expect(results).toHaveCount(1);

  await box.fill("spring");
  await expect(results).toHaveCount(2);
  await expect(results.first()).toContainText("spring");
  for (const { name, width, height, colorScheme } of SCREENS) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await box.fill("visits");
    await expect(results).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await proof(`results ${name}`);
  }

  await bob.remove(doc);
  await box.fill("ladders");
  await expect(page.getByText("Nothing has all of those words.")).toBeVisible();
  await proof("nothing found");
  await box.fill("");
  await expect(page.getByRole("tab", { name: "Mine" })).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("a pinned artifact shows first for everyone, and an agent can pin too", async ({
  page,
  agent,
  agentNamed,
  proof,
}) => {
  const joe = agentNamed("agent:joe");
  await agent.create("My plan", heading("My plan"));
  await agent.create("Launch plan", launchPlan);
  await agent.create("Spring crews", springPlan);
  await agent.create("Home page directions", homePages);
  const pricing = await agentNamed("bob@example.com").create("Bob's pricing", pitch);
  const kit = await joe.create("Team brand kit", eavesdrop);
  await joe.call("pin_artifact", { id: kit.id, pinned: true });

  await page.goto("/");
  const pinned = page.getByRole("region", { name: "Pinned" });
  await expect(pinned.getByRole("link", { name: /Team brand kit/ })).toBeVisible();
  await page.getByRole("button", { name: "Pin My plan for the team" }).click();
  await expect(pinned.getByRole("link")).toHaveCount(2);
  await page.getByRole("link", { name: /Launch plan/ }).hover();
  await proof("mine with a pin on offer");

  await page.goto(pricing.link);
  await page.getByRole("button", { name: "More" }).click();
  await proof("the menu");
  await page.getByRole("menuitem", { name: "Pin for the team" }).click();
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Unpin for the team" })).toBeVisible();

  for (const { name, width, height, colorScheme } of SCREENS) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    await expect(pinned.getByRole("link")).toHaveCount(3);
    await page.getByRole("tab", { name: "Everyone" }).click();
    await expect(pinned.getByRole("link")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await proof(`pinned ${name}`);
  }

  await page.getByRole("button", { name: "Pin My plan for the team", pressed: true }).click();
  await expect(pinned.getByRole("link", { name: /My plan/ })).toBeHidden();
  await expect(page.getByRole("link", { name: /My plan/ })).toBeVisible();
});
