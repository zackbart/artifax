const BYTE_ORDER_MARK = "\uFEFF";

export const textIn = (bytes: Uint8Array) => {
  try {
    const written = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const mark = written.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : "";
    return { mark, text: written.slice(mark.length) };
  } catch {
    return undefined;
  }
};

export const textsIn = (files: ReadonlyMap<string, Uint8Array>): ReadonlyMap<string, string> =>
  new Map([...files].map(([path, bytes]) => [path, new TextDecoder().decode(bytes)]));
