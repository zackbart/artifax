import { expect, type Locator, type Page } from "@playwright/test";
import { pageContent } from "./fixtures.ts";

export const dragOver = async (page: Page, words: string) => {
  const box = await pageContent(page)
    .locator("body")
    .evaluate((body, wanted) => {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(wanted) ?? -1;
        if (at === -1) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        return range.getBoundingClientRect().toJSON() as DOMRect;
      }
      throw new Error(`${wanted} isn't on the page`);
    }, words);
  const frame = await page.locator("iframe").boundingBox();
  const middle = frame!.y + box.y + box.height / 2;
  await page.mouse.move(frame!.x + box.x + 1, middle);
  await page.mouse.down();
  await page.mouse.move(frame!.x + box.x + box.width - 1, middle, { steps: 5 });
  await page.mouse.up();
};

export const openComments = (page: Page) => page.getByRole("button", { name: /^Comments/ }).click();

export const commentOn = async (page: Page, choose: () => Promise<unknown>, text: string) => {
  await page.getByRole("button", { name: "Add a comment" }).click();
  await choose();
  await page.getByLabel("Write a comment").fill(text);
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByLabel("Write a comment")).toBeHidden();
};

export const pin = (page: Page, number: number) => page.getByRole("button", { name: `Comment ${number}`, exact: true });

export const discussion = (page: Page, text: string) =>
  page.getByRole("complementary", { name: "Comments" }).getByRole("listitem").filter({ hasText: text });

export const expectPinAt = (page: Page, number: number, target: Locator) =>
  expect
    .poll(async () => {
      const [marker, part] = [await pin(page, number).boundingBox(), await target.boundingBox()];
      if (marker === null || part === null) return "missing";
      const middle = marker.y + marker.height / 2;
      return middle >= part.y - 13 && middle <= part.y + part.height ? "there" : "elsewhere";
    })
    .toBe("there");
