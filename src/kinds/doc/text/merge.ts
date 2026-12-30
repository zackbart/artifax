type Lines = ReadonlyArray<string>;

interface Change {
  readonly start: number;
  readonly end: number;
  readonly lines: Lines;
}

const MOST_COMPARED = 9_000_000;

const sharedLines = (a: Lines, b: Lines) => {
  const width = b.length + 1;
  const longest = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      longest[i * width + j] =
        a[i] === b[j]
          ? longest[(i + 1) * width + j + 1]! + 1
          : Math.max(longest[(i + 1) * width + j]!, longest[i * width + j + 1]!);
    }
  }
  const shared: Array<readonly [number, number]> = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) shared.push([i++, j++]);
    else if (longest[(i + 1) * width + j]! >= longest[i * width + j + 1]!) i += 1;
    else j += 1;
  }
  return shared;
};

export const changesBetween = (from: Lines, to: Lines): Array<Change> => {
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start += 1;
  let same = 0;
  while (same < Math.min(from.length, to.length) - start && from.at(-1 - same) === to.at(-1 - same)) same += 1;
  const [before, after] = [from.slice(start, from.length - same), to.slice(start, to.length - same)];
  const shared = before.length * after.length > MOST_COMPARED ? [] : sharedLines(before, after);
  const changes: Array<Change> = [];
  let [i, j] = [0, 0];
  for (const [a, b] of [...shared, [before.length, after.length] as const]) {
    if (a > i || b > j) changes.push({ start: start + i, end: start + a, lines: after.slice(j, b) });
    [i, j] = [a + 1, b + 1];
  }
  return changes;
};

const isInsert = ({ start, end }: Change) => start === end;

const touches = (a: Change, b: Change) =>
  a.start === b.start && a.end === b.end ? !isInsert(a) : a.start < b.end && b.start < a.end;

const isSame = (a: Change, b: Change) =>
  a.start === b.start && a.end === b.end && a.lines.join("\n") === b.lines.join("\n");

export type Side = "mine" | "theirs";

export const merge = (was: string, mine: string, theirs: string, prefer?: Side): string | undefined => {
  if (mine === was || mine === theirs) return theirs;
  if (theirs === was) return mine;
  const lines = was.split("\n");
  const ours = changesBetween(lines, mine.split("\n"));
  const others = changesBetween(lines, theirs.split("\n"));
  const kept = ours.filter((change) => !others.some((other) => isSame(change, other)));
  const clashing = kept.filter((change) => others.some((other) => touches(change, other)));
  if (clashing.length > 0 && prefer === undefined) return undefined;
  const all = [
    ...others.filter((other) => prefer !== "mine" || !kept.some((change) => touches(change, other))),
    ...kept.filter((change) => prefer !== "theirs" || !clashing.includes(change)),
  ].toSorted((a, b) => a.start - b.start || a.end - b.end);
  const merged: Array<string> = [];
  let at = 0;
  for (const { start, end, lines: changed } of all) {
    merged.push(...lines.slice(at, start), ...changed);
    at = end;
  }
  return [...merged, ...lines.slice(at)].join("\n");
};
