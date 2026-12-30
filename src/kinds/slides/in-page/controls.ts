const LOOK = `
div { position: fixed; right: 16px; bottom: 16px; display: flex; gap: 8px }
button {
  padding: 8px 14px; border: 1px solid #ebebe8; border-radius: 8px; background: #fff; color: #1f1f1e;
  box-shadow: 0 4px 16px rgb(0 0 0 / 10%); font: 500 13px/1.4 system-ui, sans-serif; cursor: pointer;
}
button:hover { background: #f3f3f1 }
button:focus-visible { outline: 2px solid #1f1f1e; outline-offset: 2px }
[hidden] { display: none }
@media print { div { display: none } }`;

export const CONTROLS = "artifax-controls";

interface Actions {
  readonly present: (on: boolean) => void;
}

export const addControls = ({ present }: Actions) => {
  const host = document.createElement(CONTROLS);
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = LOOK;
  const bar = document.createElement("div");
  root.append(style, bar);

  const button = (label: string, act: () => void) => {
    const made = document.createElement("button");
    made.textContent = label;
    made.addEventListener("click", act);
    bar.append(made);
    return made;
  };

  const show = (presenting: boolean, fills: boolean) => {
    pdf.hidden = presenting;
    start.hidden = presenting;
    done.hidden = !presenting || fills;
  };

  const stop = () => {
    present(false);
    show(false, false);
    if (document.fullscreenElement !== null) void document.exitFullscreen();
  };

  const pdf = button("Save as PDF", () => window.print());
  const fillScreen = async () => {
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      show(true, false);
    }
  };
  const start = button("Present", () => {
    present(true);
    show(true, true);
    void fillScreen();
  });
  const done = button("Done", stop);
  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement === null) stop();
  });
  show(false, false);
  document.body.append(host);
  return { stop };
};
