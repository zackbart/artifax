import type { Box, Seen, View } from "../kinds/kind.ts";

const HOST = "https://browser.internal/v1/devtools/browser";
const GIVE_UP_AFTER_MS = 25_000;
const SETTLE_WITHIN_MS = 6_000;
const TALLEST_SCREEN = 12_000;
const MOST_RESIZES = 4;
const MOST_PICTURES = 3;
const MOST_ERRORS = 10;

export type Browser = Pick<Fetcher, "fetch">;

interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly message: string };
}

interface Thrown {
  readonly text: string;
  readonly exception?: { readonly description?: string; readonly value?: unknown };
}

interface Said {
  readonly value?: unknown;
  readonly description?: string;
}

interface Logged {
  readonly level: string;
  readonly text: string;
  readonly url?: string;
}

export interface Look {
  readonly seen: Seen;
  readonly from: number;
  readonly to: number;
  readonly pictures: ReadonlyArray<Uint8Array>;
  readonly errors: ReadonlyArray<string>;
}

const connect = async (browser: Browser, signal: AbortSignal) => {
  const opened = await browser.fetch(HOST, { method: "POST", signal });
  if (!opened.ok) throw new Error(`No browser: ${opened.status} ${await opened.text()}`);
  const { sessionId } = await opened.json<{ sessionId: string }>();
  const { webSocket } = await browser.fetch(`${HOST}/${sessionId}`, { headers: { Upgrade: "websocket" }, signal });
  if (webSocket === null) throw new Error("The browser didn't answer");
  return webSocket;
};

const startTalking = (socket: WebSocket, heard: (method: string, params: Record<string, unknown>) => void) => {
  const waiting = new Map<number, ReturnType<typeof Promise.withResolvers<Record<string, unknown>>>>();
  let last = 0;
  let hasHungUp = false;
  socket.addEventListener("message", ({ data }) => {
    const text = typeof data === "string" ? data : new TextDecoder().decode(data);
    const { id, method, params = {}, result = {}, error } = JSON.parse(text) as Message;
    if (method !== undefined) heard(method, params);
    if (id === undefined) return;
    if (error === undefined) waiting.get(id)?.resolve(result);
    else waiting.get(id)?.reject(new Error(error.message));
    waiting.delete(id);
  });
  const stopWaiting = () => {
    for (const answer of waiting.values()) answer.reject(new Error("The browser closed"));
    waiting.clear();
  };
  socket.addEventListener("close", stopWaiting);
  socket.accept();
  const ask = (method: string, params: Record<string, unknown> = {}, sessionId?: string) => {
    last += 1;
    const answer = Promise.withResolvers<Record<string, unknown>>();
    waiting.set(last, answer);
    socket.send(JSON.stringify({ id: last, method, params, ...(sessionId !== undefined && { sessionId }) }));
    return answer.promise;
  };
  const hangUp = () => {
    if (hasHungUp) return;
    hasHungUp = true;
    socket.send(JSON.stringify({ id: 0, method: "Browser.close" }));
    socket.close();
    stopWaiting();
  };
  return { ask, hangUp };
};

const SETTLE = `(async () => {
  const frame = () => new Promise((done) => requestAnimationFrame(done));
  for (let y = 0; y < document.documentElement.scrollHeight && y < 30000; y += innerHeight) {
    scrollTo({ top: y, behavior: "instant" });
    await frame();
  }
  scrollTo({ top: 0, behavior: "instant" });
  await document.fonts.ready;
  await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
  await new Promise((done) => setTimeout(done, 300));
  await frame();
})()`;

const measure = ({ hide, only, boxes }: View) => `(() => {
  const [hide, only, boxes] = ${JSON.stringify([hide ?? null, only ?? null, boxes ?? null])};
  if (hide !== null) for (const element of document.querySelectorAll(hide)) element.remove();
  const root = document.documentElement;
  const chosen = only === null ? null : document.querySelector(only)?.getBoundingClientRect();
  const rect = chosen && { x: chosen.x + scrollX, y: chosen.y + scrollY, width: chosen.width, height: chosen.height };
  return {
    width: Math.max(root.scrollWidth, root.clientWidth),
    height: Math.max(root.scrollHeight, document.body?.scrollHeight ?? 0),
    rect: rect ?? null,
    boxes: boxes === null ? [] : [...document.querySelectorAll(boxes)].map((box) => {
      const { artifaxPage, artifaxNeeds } = box.dataset;
      const [needsWidth, needsHeight] = artifaxNeeds?.split(" ").map(Number) ?? [box.scrollWidth, box.scrollHeight];
      return { id: artifaxPage ?? box.id, width: box.clientWidth, height: box.clientHeight, needsWidth, needsHeight };
    }),
  };
})()`;

interface Measured {
  readonly width: number;
  readonly height: number;
  readonly rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
  readonly boxes: ReadonlyArray<Box>;
}

const firstLine = (text: string) => text.split("\n")[0] ?? "";

const within = (milliseconds: number, wait: Promise<unknown>) =>
  Promise.race([wait, new Promise((done) => setTimeout(done, milliseconds))]);

interface Shot {
  readonly address: string;
  readonly view: View;
  readonly from: number;
}

const photograph = async (browser: Browser, { address, view, from }: Shot, signal: AbortSignal): Promise<Look> => {
  const errors = new Set<string>();
  const quiet = Promise.withResolvers<void>();
  const note = (text: string) => {
    if (errors.size < MOST_ERRORS) errors.add(text.slice(0, 300));
  };
  const heard = (method: string, params: Record<string, unknown>) => {
    if (method === "Page.lifecycleEvent" && params["name"] === "networkIdle") quiet.resolve();
    if (method === "Runtime.exceptionThrown") {
      const { text, exception } = params["exceptionDetails"] as Thrown;
      note(firstLine(exception?.description ?? String(exception?.value ?? text)));
    }
    if (method === "Runtime.consoleAPICalled" && params["type"] === "error") {
      const said = params["args"] as ReadonlyArray<Said>;
      note(firstLine(said.map(({ value, description }) => String(value ?? description ?? "")).join(" ")));
    }
    if (method === "Log.entryAdded") {
      const { level, text, url = "" } = params["entry"] as Logged;
      const file = url.startsWith(address) ? url.slice(address.length) : url;
      if (level === "error" && !url.endsWith("/favicon.ico")) note(file === "" ? text : `${file}: ${text}`);
    }
  };

  const { ask, hangUp } = startTalking(await connect(browser, signal), heard);
  signal.addEventListener("abort", hangUp);
  try {
    signal.throwIfAborted();
    const { targetId } = await ask("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await ask("Target.attachToTarget", { targetId, flatten: true });
    const page = (method: string, params?: Record<string, unknown>) => ask(method, params, String(sessionId));
    const run = async (expression: string) =>
      (
        (await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))["result"] as {
          value: unknown;
        }
      ).value;

    await Promise.all([page("Page.enable"), page("Runtime.enable"), page("Log.enable")]);
    const setScreen = (height: number) =>
      page("Emulation.setDeviceMetricsOverride", { width: view.width, height, deviceScaleFactor: 1, mobile: false });
    await setScreen(view.height);
    await page("Emulation.setScrollbarsHidden", { hidden: true });
    await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await page("Page.navigate", { url: address + view.page });
    await page("Page.setLifecycleEventsEnabled", { enabled: true });
    await within(SETTLE_WITHIN_MS, quiet.promise);
    await within(SETTLE_WITHIN_MS, run(SETTLE));

    for (let screen = view.height, times = 0; view.drawsPagesInside === true && times < MOST_RESIZES; times += 1) {
      const { height } = (await run(measure(view))) as Measured;
      const needed = Math.min(height, TALLEST_SCREEN);
      if (needed === screen) break;
      screen = needed;
      await setScreen(screen);
      await run(SETTLE);
    }
    const { rect, ...measured } = (await run(measure(view))) as Measured;
    const whole = rect ?? { x: 0, y: 0, width: view.width, height: measured.height };
    const bottom = Math.ceil(whole.height);
    const starts = Array.from({ length: MOST_PICTURES }, (_, index) => from + index * view.perPicture).filter(
      (start) => start < bottom,
    );
    const pictures: Array<Uint8Array> = [];
    for (const start of starts) {
      const { data } = await page("Page.captureScreenshot", {
        format: "jpeg",
        quality: 80,
        captureBeyondViewport: true,
        clip: {
          x: whole.x,
          y: whole.y + start,
          width: whole.width,
          height: Math.min(view.perPicture, bottom - start),
          scale: view.scale,
        },
      });
      pictures.push(Uint8Array.fromBase64(String(data)));
    }
    const to = Math.min(bottom, from + starts.length * view.perPicture);
    return { seen: { ...measured, height: bottom }, from, to, pictures, errors: [...errors] };
  } finally {
    hangUp();
  }
};

export const takePictures = async (browser: Browser, shot: Shot) => {
  const late = new AbortController();
  const tooLong = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    late.abort();
    tooLong.reject(new Error("The browser took too long"));
  }, GIVE_UP_AFTER_MS);
  try {
    return await Promise.race([photograph(browser, shot, late.signal), tooLong.promise]);
  } finally {
    clearTimeout(timer);
  }
};
