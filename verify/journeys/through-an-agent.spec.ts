import { expect, pageContent, test } from "../fixtures.ts";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/p9sAAAAASUVORK5CYII=",
  "base64",
);

test("a named agent makes a page, hears what's broken, and fixes it with an uploaded image", async ({
  page,
  agentNamed,
  proof,
}) => {
  const joe = agentNamed("agent:joe");
  const draft = await joe.create("Spring report", {
    "index.html": '<!doctype html><h1>Spring report</h1><img src="chart.png" alt="Chart" width="80" height="80">',
  });
  expect(draft.problems).toEqual(["index.html uses chart.png, which isn't saved in this artifact."]);

  const { link } = await joe.call<{ link: string }>("create_upload_link");
  const sent = await fetch(link, { method: "PUT", body: PIXEL });
  const { upload } = (await sent.json()) as { upload: string };
  const files = [{ path: "chart.png", upload }];
  expect(await joe.call("update_artifact", { id: draft.id, basedOn: draft.save, files })).toMatchObject({
    problems: [],
  });

  await page.goto(draft.link);
  const chart = pageContent(page).getByAltText("Chart");
  await expect(chart).toHaveJSProperty("naturalWidth", 1);
  await expect(page.getByText("Created by joe (agent)")).toBeVisible();
  await proof("fixed");
});
