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
  const doc = await bob.create("Wharf crews", {
    ...springPlan,
    "doc.md": `${springPlan["doc.md"]}\nThe wharf crew needs taller scaffolds.\n`,
  });
  await bob.create("Pitch for the wharf", { ...pitch, "slides/price.html": "<h2>$180 a visit to the wharf</h2>" });
  await agent.create("Home page directions", {
    ...homePages,
    "home-a.html": `${homePages["home-a.html"]}<p>Open at the wharf all week.</p>`,
  });

  await page.goto("/");
  const box = page.getByRole("searchbox");
  await box.fill("scaffolds");
  const results = page.getByRole("list").getByRole("link");
  await expect(results).toHaveCount(1);
  await expect(results).toContainText("Wharf crews");
  await expect(results.locator("mark")).toHaveText(["scaffolds"]);
  await expect(page.getByText("1 found")).toBeVisible();

  await results.click();
  await expect(pageContent(page).getByText("taller scaffolds")).toBeVisible();
  await page.goBack();
  await expect(box).toHaveValue("scaffolds");
  await expect(results).toHaveCount(1);

  await box.fill("wharf crew");
  await expect(page.getByText("1 found")).toBeVisible();
  await expect(results).toContainText("Wharf crews");
  for (const { name, width, height, colorScheme } of SCREENS) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await box.fill("wharf");
    await expect(results).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await proof(`results ${name}`);
  }

  await bob.remove(doc);
  await box.fill("scaffolds");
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
  await agent.create("Harbor plan", heading("Harbor plan"));
  await agent.create("Harbor launch", launchPlan);
  await agent.create("Harbor crews", springPlan);
  await agent.create("Harbor directions", homePages);
  const pricing = await agentNamed("bob@example.com").create("Harbor pricing", pitch);
  const kit = await joe.create("Team brand kit", eavesdrop);
  await joe.call("pin_artifact", { id: kit.id, pinned: true });

  await page.goto("/");
  const pinned = page.getByRole("region", { name: "Pinned" });
  await expect(pinned.getByRole("link", { name: /Team brand kit/ })).toBeVisible();
  await page.getByRole("button", { name: "Pin Harbor plan for the team" }).click();
  await expect(pinned.getByRole("link")).toHaveCount(2);
  await page.getByRole("link", { name: /Harbor launch/ }).hover();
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

  await page.getByRole("button", { name: "Pin Harbor plan for the team", pressed: true }).click();
  await expect(pinned.getByRole("link", { name: /Harbor plan/ })).toBeHidden();
  await expect(page.getByRole("link", { name: /Harbor plan/ })).toBeVisible();
});

test("a search that can't get through says so, instead of keeping what it found before", async ({
  page,
  agent,
  appErrors,
  proof,
}) => {
  await agent.create("Downpipe prices", { "doc.md": "Downpipes by the metre.\n" });
  await agent.create("Chimney prices", { "doc.md": "Chimneys by the hour.\n" });
  await page.goto("/");
  const field = page.getByRole("searchbox");
  await field.fill("downpipes");
  await expect(page.getByText("1 found")).toBeVisible();
  await page.context().setOffline(true);
  await field.fill("chimneys");
  await expect(page.getByText("The search didn't work.")).toBeVisible({ timeout: 3_000 });
  await expect(page.getByText("Downpipe prices")).toBeHidden();
  await proof("search-offline");
  await page.context().setOffline(false);
  await expect(page.getByText("Chimney prices")).toBeVisible();
  expect(appErrors.splice(0).length).toBeGreaterThan(0);
});

test("a list that didn't load says so soon, and comes back by itself", async ({ page, agent, appErrors, proof }) => {
  await agent.create("Loft plan", { "doc.md": "Insulate it.\n" });
  await page.route(/\/api\/artifacts$/, (route) => route.fulfill({ status: 500 }));
  await page.goto("/");
  await expect(page.getByText("Your pages didn't load.")).toBeVisible({ timeout: 3_000 });
  await proof("list-did-not-load");
  await page.unroute(/\/api\/artifacts$/);
  await expect(page.getByText("Loft plan")).toBeVisible({ timeout: 10_000 });
  expect(appErrors.splice(0).length).toBeGreaterThan(0);
});
