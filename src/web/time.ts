const DAY_MS = 24 * 60 * 60 * 1000;

const UNITS: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
  ["day", DAY_MS],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });

export const timeAgo = (at: number, now = Date.now()) => {
  const elapsed = now - at;
  if (elapsed > 14 * DAY_MS) return date.format(at);
  const unit = UNITS.find(([, length]) => elapsed >= length);
  return unit === undefined ? "just now" : relative.format(-Math.floor(elapsed / unit[1]), unit[0]);
};
