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

test("a page can read its own files and nothing else", async ({ page, agent, url, proof }) => {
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
