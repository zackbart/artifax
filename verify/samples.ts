const PAGE = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="css/site.css">
<h1>Launch plan</h1>
<p id="steps">No steps yet</p>
<button>Clicked 0 times</button>
<label>Note <input></label>
<script type="module" src="js/app.js"></script>`;

const SCRIPT = `import { sentence } from "./sentence.js";
const { steps } = await (await fetch("data/steps.json")).json();
document.querySelector("#steps").textContent = sentence(steps);
let clicks = 0;
const button = document.querySelector("button");
button.onclick = () => { button.textContent = "Clicked " + ++clicks + " times"; };`;

export const launchPlan = {
  "index.html": PAGE,
  "css/site.css":
    "body { font: 18px system-ui; padding: 2rem; color: rgb(20, 60, 40); background: rgb(238, 246, 238); }",
  "js/app.js": SCRIPT,
  "js/sentence.js": 'export const sentence = (steps) => "Steps: " + steps.join(", ");',
  "data/steps.json": '{ "steps": ["draft", "review", "send"] }',
};

export const heading = (text: string) => ({
  "index.html": `<!doctype html><meta charset="utf-8"><h1>${text}</h1><label>Note <input></label>`,
});

export const pitch = {
  "deck.json": '{ "slides": ["cover", "plan", "price"] }',
  "deck.css": `.slide { display: flex; flex-direction: column; justify-content: center; gap: 48px; padding: 120px 140px; background: #f7f4ec; color: #1d2b24 }
h1, h2, p, ol { margin: 0 }
h1 { max-width: 12em; font-size: 150px; line-height: 1.02; letter-spacing: -0.03em }
h2 { font-size: 96px; letter-spacing: -0.02em }
ol { display: grid; gap: 28px; padding-left: 1.2em; font-size: 52px }
p { font-size: 52px }
#cover { background: #1d3b2e; color: #f7f4ec }`,
  "slides/cover.html": "<h1>Clean gutters by April</h1><p>A plan for the spring rush</p>",
  "slides/plan.html":
    "<h2>Three weeks of work</h2><ol><li>Call last year's customers</li><li>Book two crews</li><li>Send photos after each visit</li></ol>",
  "slides/price.html": "<h2>$180 a visit</h2><p>Two visits, a full report and photos.</p>",
};

const logo = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64"><path d="M4 12h56v12a28 28 0 0 1-56 0z" fill="${color}"/><text x="76" y="43" font-family="Georgia" font-size="34" fill="${color}">Eavesdrop</text></svg>`;

export const eavesdrop = {
  "brand.json": JSON.stringify({
    about: "Gutter cleaning for old houses. Careful, on time and easy to book.",
    colors: [
      { name: "Forest", value: "#1d3b2e", use: "Backgrounds and headings" },
      { name: "Paper", value: "#f7f4ec", role: "background", use: "Page backgrounds" },
      { name: "Copper", value: "#b5622d", role: "accent", use: "Buttons, one per screen" },
      { name: "Ink", value: "rgb(29 43 36)", role: "text", use: "Text" },
    ],
    fonts: [
      { name: "Fraunces", role: "heading", use: "Headings", weights: [400, 700], fallback: "serif" },
      { name: "Eave Sans", role: "body", use: "Everything else", files: [{ file: "fonts/eave.woff2", weight: 400 }] },
    ],
    logos: [
      { name: "On dark", file: "logos/light.svg", on: "Forest", use: "Headers and trucks" },
      { name: "On light", file: "logos/dark.svg", on: "Paper", use: "Letters and invoices" },
    ],
    voice: ["Say what it costs before anything else.", "Talk like a neighbor, not a salesperson."],
    rules: ["Copper is for one button at a time.", "Never put the logo on a photo."],
  }),
  "fonts/eave.woff2": "not really a font",
  "logos/light.svg": logo("#f7f4ec"),
  "logos/dark.svg": logo("#1d3b2e"),
};

export const harbor = {
  "brand.json": JSON.stringify({
    about: "Night-mode coastal studio.",
    colors: [
      { name: "Midnight", value: "#122230", role: "background", use: "Page backgrounds" },
      { name: "Fog", value: "#edf2f7", role: "text", use: "Main text" },
      { name: "Signal", value: "#e07a3f", role: "accent", use: "Links and highlights" },
    ],
    fonts: [
      { name: "Georgia", role: "heading", use: "Headings", fallback: "serif" },
      { name: "Verdana", role: "body", use: "Body copy", fallback: "sans-serif" },
    ],
    logos: [{ name: "Main", file: "logos/dark.svg", on: "Midnight", use: "Headers" }],
  }),
  "logos/dark.svg": logo("#edf2f7"),
};

const home = (color: string, heading: string) => `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="shared.css">
<style>header { background: ${color} }</style>
<header><nav>Eavesdrop</nav><h1>${heading}</h1><p>Two visits a year, from $180.</p><button onclick="this.textContent = 'Booked'">Book a visit</button></header>
<section><h2>How it works</h2><ol><li>We clear every gutter by hand</li><li>We flush the downspouts</li><li>You get photos the same day</li></ol></section>`;

export const homePages = {
  "board.json": JSON.stringify({
    rows: [
      {
        title: "Home page",
        note: "Two directions for the first screen.",
        items: [
          { file: "home-a.html", title: "A, quiet" },
          { file: "home-b.html", title: "B, warm" },
        ],
      },
      {
        title: "On a phone",
        items: [
          { file: "home-a.html", title: "A", width: 390 },
          { file: "home-b.html", title: "B", width: 390, note: "The button drops below the fold." },
          { file: "logos/dark.svg", title: "Logo", width: 480 },
        ],
      },
    ],
  }),
  "shared.css": `body { margin: 0; font: 22px/1.5 system-ui; color: #1d2b24; background: #f7f4ec }
header, section { padding: 64px 8vw }
header { color: #f7f4ec }
h1 { margin: 80px 0 16px; max-width: 11em; font: 700 clamp(44px, 6.5vw, 96px)/1.05 Georgia }
button { margin: 24px 0 64px; padding: 16px 28px; border: 0; background: #f7f4ec; font: 600 20px system-ui }`,
  "home-a.html": home("#1d3b2e", "Clean gutters, no fuss"),
  "home-b.html": home("#b5622d", "Your gutters, looked after"),
  "logos/dark.svg": logo("#1d3b2e"),
};

export const springPlan = {
  "doc.md": `We will run two crews this spring and start with last year's customers.

## What we decided

- Two visits a year, from **$180**
- Photos after *every* visit, sent the same day
- No work on roofs steeper than 40 degrees

## Next steps

- [x] Book two crews
- [ ] Call last year's customers
- [ ] Order new ladders
  - [ ] Ask about the [longer ones](https://example.com/ladders)

## Dates

| When | What |
| --- | --- |
| February 1 | First calls |
| March 15 | First visits |

> If it rains for three days, we move everyone by a week.

![The logo](images/logo.svg)
`,
  "images/logo.svg": logo("#1d3b2e"),
};

const TOWNS = ["Ashford", "Dover", "Hythe", "Margate"];
const FIRST = ["Ridge", "Slate", "Copper", "Hollow", "Bright", "Stone", "Harbor", "Fern"];
const LAST = ["& Co", "Brothers", "Roofing", "Tiles"];

export const roofers = Array.from({ length: 120 }, (_, index) => ({
  name: `${FIRST[index % FIRST.length]} ${LAST[Math.floor(index / FIRST.length) % LAST.length]}`,
  town: TOWNS[(index * 7) % TOWNS.length],
  price: 140 + ((index * 37) % 160),
  quote: index === 3 ? null : `They said they could start in ${1 + (index % 9)} weeks.`,
  photo: index % 2 === 0 ? "photos/slate.png" : "photos/tile.png",
  notes: index === 0 ? `Called twice. ${"They only work on slate, and only in dry weather. ".repeat(60)}The end.` : "",
}));

export const rooferSite = {
  "index.html": `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Roofers</title>
<link rel="stylesheet" href="assets/site.css">
<header><h1>Roofers near us</h1><nav><a href="pages/towns.html">By town</a></nav></header>
<form><label>Town <select name="town"><option value="">Choose a town</option></select></label>
<label>Under $<input name="under" type="number" value="300" step="20"></label></form>
<p id="summary"></p>
<ul id="results"></ul>
<script type="module" src="assets/app.js"></script>
</html>`,
  "pages/towns.html": `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>By town</title>
<link rel="stylesheet" href="../assets/site.css">
<header><h1>By town</h1><nav><a href="../index.html">Everyone</a></nav></header>
<table><tbody></tbody></table>
<script type="module" src="../assets/towns.js"></script>`,
  "assets/site.css": `body { margin: 0; font: 17px/1.5 system-ui; color: #1d2b24; background: #f7f4ec }
header { display: flex; align-items: baseline; justify-content: space-between; padding: 40px 6vw 16px }
h1 { margin: 0; font: 700 40px/1.1 Georgia }
a { color: #b5622d }
form, #summary, table { margin: 0 6vw 16px }
form { display: flex; flex-wrap: wrap; gap: 16px }
select, input { padding: 8px; font: inherit }
ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 20px; margin: 0; padding: 0 6vw 60px; list-style: none }
li img { display: block; width: 100%; height: 130px; object-fit: cover; border-radius: 8px }
td { padding: 6px 24px 6px 0 }`,
  "assets/data.js": `export const towns = async () => (await research.query("towns")).rows;
export const inTown = async (town, under) => (await research.query("by-town", [town, under])).rows;`,
  "assets/app.js": `import { inTown, towns } from "./data.js";
const form = document.querySelector("form");
const kept = new URLSearchParams(location.search);
const show = async () => {
  const town = form.town.value;
  const found = town === "" ? [] : await inTown(town, Number(form.under.value));
  document.querySelector("#summary").textContent = town === "" ? "Pick a town to start." : found.length + " roofers in " + town;
  document.querySelector("#results").replaceChildren(...found.map(({ name, price, photo }) => {
    const item = document.createElement("li");
    const picture = Object.assign(new Image(), { src: research.file(photo), alt: "" });
    const words = document.createElement("p");
    words.textContent = name + ", $" + price;
    item.append(picture, words);
    return item;
  }));
};
for (const { town } of await towns()) form.town.add(new Option(town, town));
form.town.value = kept.get("town") ?? "";
form.under.value = kept.get("under") ?? "300";
form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", () => {
  history.replaceState(null, "", "?" + new URLSearchParams(new FormData(form)));
  void show();
});
await show();`,
  "assets/towns.js": `import { towns } from "./data.js";
for (const { town, roofers, cheapest } of await towns()) {
  const row = document.querySelector("tbody").insertRow();
  for (const words of [town, roofers + " roofers", "from $" + cheapest]) row.insertCell().textContent = words;
}`,
  "public.json": JSON.stringify({
    queries: {
      "towns": "SELECT town, count(*) AS roofers, min(price) AS cheapest FROM roofers GROUP BY town ORDER BY town",
      "by-town": "SELECT name, price, photo FROM roofers WHERE town = ? AND price < ? ORDER BY price",
    },
    files: ["photos/"],
  }),
};
