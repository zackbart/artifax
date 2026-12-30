export interface Size {
  readonly artifax: "size";
  readonly width: number;
  readonly height: number;
  readonly followsScreen: boolean;
}

const root = document.documentElement;
let screen = innerHeight;
let followsScreen = false;
let lastSent = "";

const heightOf = () =>
  root.scrollHeight > innerHeight
    ? root.scrollHeight
    : Math.min(innerHeight, Math.ceil(root.getBoundingClientRect().height));

const report = () => {
  const size: Size = { artifax: "size", width: root.scrollWidth, height: heightOf(), followsScreen };
  const text = JSON.stringify(size);
  if (text === lastSent) return;
  lastSent = text;
  window.parent.postMessage(size, "*");
};

const checkScreen = () => {
  if (innerHeight > screen && root.scrollHeight > innerHeight + 1) followsScreen = true;
  screen = innerHeight;
  report();
};

if (window.parent !== window) {
  addEventListener("load", () => {
    new ResizeObserver(report).observe(document.body);
    addEventListener("resize", checkScreen);
    report();
  });
}
