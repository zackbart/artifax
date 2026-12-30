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
