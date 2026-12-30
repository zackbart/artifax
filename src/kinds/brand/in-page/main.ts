import "./style.css";

const SAID_FOR_MS = 1_600;
const status = document.querySelector<HTMLElement>(".copied");
let quiet: number | undefined;

const say = (words: string) => {
  if (status === null) return;
  status.textContent = words;
  window.clearTimeout(quiet);
  quiet = window.setTimeout(() => (status.textContent = ""), SAID_FOR_MS);
};

const copy = (text: string) => {
  const holder = document.createElement("textarea");
  holder.value = text;
  holder.style.cssText = "position: fixed; opacity: 0";
  document.body.append(holder);
  holder.select();
  const isCopied = document.execCommand("copy");
  holder.remove();
  return isCopied;
};

for (const button of document.querySelectorAll<HTMLElement>("[data-copy]")) {
  button.addEventListener("click", () => {
    const value = button.dataset["copy"] ?? "";
    say(copy(value) ? `Copied ${value}` : `Couldn't copy. Select ${value} instead.`);
    button.focus();
  });
}
