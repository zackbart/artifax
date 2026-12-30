import { expect, pageContent, test } from "../fixtures.ts";

const probe = (appUrl: string) => `<!doctype html><meta charset="utf-8"><ul></ul><script type="module">
const report = async (name, reach) => {
  const item = document.createElement("li");
  try { await reach(); item.textContent = name + ": reached"; } catch { item.textContent = name + ": blocked"; }
  document.querySelector("ul").append(item);
};
await report("parent page", () => window.parent.document.title);
await report("cookies", () => document.cookie);
await report("storage", () => localStorage.length);
await report("the internet", () => fetch("https://example.com/", { mode: "no-cors" }));
await report("app API", () => fetch("${appUrl}/api/artifacts", { mode: "no-cors", credentials: "include" }));
await report("its own files", async () => { if (!(await fetch("data.json")).ok) throw new Error(); });
</script>`;

test("a page can't reach the app, the viewer's sign-in or the internet", async ({ page, agent, url, proof }) => {
  const { id } = await agent.create("Probe", { "index.html": probe(url), "data.json": "{}" });
  await page.goto(`/a/${id}`);
  await expect(pageContent(page).getByRole("listitem")).toHaveText([
    "parent page: blocked",
    "cookies: blocked",
    "storage: blocked",
    "the internet: blocked",
    "app API: blocked",
    "its own files: reached",
  ]);
  await proof("blocked");
});

const LOADS = [
  "https://cdnjs.cloudflare.com/ajax/libs/chart/4/chart.js",
  "https://cdn.jsdelivr.net/npm/d3@7",
  "https://fonts.gstatic.com/s/inter/inter.woff2",
  "https://fonts.googleapis.com/css2?family=Inter",
];

const shopping = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">
<link rel="stylesheet" href="https://styles.example.com/site.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/chart/4/chart.js"></script>
<script src="https://cdn.jsdelivr.net/npm/d3@7"></script>
<script src="https://cdn.jsdelivr.net/gh/someone/script.js"></script>
<script src="https://scripts.example.com/tracker.js"></script>
<img src="https://cdnjs.cloudflare.com/pixel.png" alt="">
<p style="font-family: Inter">Report</p>
<script type="module">
await fetch("https://cdnjs.cloudflare.com/collect", { method: "POST", mode: "no-cors", body: "secret" }).catch(() => {});
await document.fonts.load("16px Inter").catch(() => {});
document.body.append("Finished");
</script>`;

test("a page can load well-known libraries and Google Fonts, but nothing else from outside", async ({
  page,
  agent,
}) => {
  const reached: Array<string> = [];
  await page.route(/^https:/, async (route) => {
    const address = route.request().url();
    reached.push(address);
    const isFontSheet = address.startsWith("https://fonts.googleapis.com");
    await route.fulfill({
      contentType: isFontSheet ? "text/css" : "text/javascript",
      headers: { "access-control-allow-origin": "*" },
      body: isFontSheet
        ? `@font-face { font-family: Inter; src: url(https://fonts.gstatic.com/s/inter/inter.woff2) }`
        : "",
    });
  });
  const { id } = await agent.create("Report", { "index.html": shopping });
  await page.goto(`/a/${id}`);
  await expect(pageContent(page).getByText("Finished")).toBeVisible();
  expect(reached.toSorted()).toEqual(LOADS.toSorted());
});
