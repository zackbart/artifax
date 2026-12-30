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

const LONGEST_LETTER = 4;
const isInsideLetter = (byte: number | undefined) => byte !== undefined && (byte & 0xc0) === 0x80;

interface Place {
  readonly isFirst: boolean;
  readonly isLast: boolean;
}

export const textPart = (bytes: Uint8Array, { isFirst, isLast }: Place) => {
  let start = 0;
  while (start < LONGEST_LETTER && isInsideLetter(bytes[start])) start += 1;
  for (let cut = 0; cut < (isLast ? 1 : LONGEST_LETTER); cut += 1) {
    const used = bytes.length - cut;
    const read = textIn(bytes.subarray(start, used));
    if (read !== undefined) return { text: isFirst ? read.text : read.mark + read.text, used };
  }
  return undefined;
};
