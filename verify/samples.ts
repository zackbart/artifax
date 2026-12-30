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
      { name: "Paper", value: "#f7f4ec", use: "Page backgrounds" },
      { name: "Copper", value: "#b5622d", use: "Buttons, one per screen" },
      { name: "Ink", value: "rgb(29 43 36)", use: "Text" },
    ],
    fonts: [
      { name: "Fraunces", use: "Headings", weights: [400, 700], fallback: "serif" },
      { name: "Eave Sans", use: "Everything else", files: [{ file: "fonts/eave.woff2", weight: 400 }] },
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
