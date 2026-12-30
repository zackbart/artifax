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
