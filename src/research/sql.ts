import { DatabaseRefusal } from "./refusal.ts";

export type Value = string | number | null;

export interface Command {
  readonly sql: string;
  readonly params: ReadonlyArray<Value>;
}

export interface Statement extends Command {
  readonly verb: string;
}

type Use = "read" | "change";

interface Token {
  readonly kind: "word" | "value" | "end" | "other";
  readonly text: string;
  readonly at: number;
  readonly depth: number;
}

const LONGEST_SQL = 90_000;
const MOST_PARAMS = 100;
const BIGGEST_WHOLE_NUMBER = 2 ** 63;
export const BIGGEST_VALUE = 2_000_000;

const READS = new Set(["SELECT", "VALUES"]);
const ROW_CHANGES = new Set(["INSERT", "REPLACE", "UPDATE", "DELETE"]);
const TABLE_CHANGES = new Set(["CREATE", "DROP", "ALTER", "REINDEX", "ANALYZE"]);
const QUOTES: Readonly<Record<string, string>> = { "'": "'", '"': '"', "`": "`", "[": "]" };
const SPACE = /[ \t\n\f\r]/;
const WORD = /[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*/y;
const NAMED_OR_NUMBERED = /\?\d|[:@$#][\w:\u0080-\uffff]/y;

export const bytesIn = (text: string) => new TextEncoder().encode(text).length;

const startsAt = (pattern: RegExp, sql: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.exec(sql)?.[0];
};

const endOfQuote = (sql: string, start: number, close: string) => {
  for (let at = sql.indexOf(close, start + 1); at !== -1; at = sql.indexOf(close, at + 2)) {
    if (close === "]" || sql[at + 1] !== close) return at + 1;
  }
  throw new DatabaseRefusal("A quote in the SQL never closes.");
};

const endOfComment = (sql: string, start: number, close: string) => {
  const end = sql.indexOf(close, start + 2);
  if (end !== -1) return end + close.length;
  if (close === "\n") return sql.length;
  throw new DatabaseRefusal("A comment in the SQL never closes.");
};

const tokensIn = (sql: string) => {
  const tokens: Array<Token> = [];
  let depth = 0;
  let at = 0;
  while (at < sql.length) {
    const char = sql.charAt(at);
    const quote = QUOTES[char];
    const word = startsAt(WORD, sql, at);
    if (SPACE.test(char)) at += 1;
    else if (sql.startsWith("--", at)) at = endOfComment(sql, at, "\n");
    else if (sql.startsWith("/*", at)) at = endOfComment(sql, at, "*/");
    else if (quote !== undefined) {
      tokens.push({ kind: "other", text: char, at, depth });
      at = endOfQuote(sql, at, quote);
    } else if (word !== undefined) {
      tokens.push({ kind: "word", text: word.toUpperCase(), at, depth });
      at += word.length;
    } else {
      if (startsAt(NAMED_OR_NUMBERED, sql, at) !== undefined) {
        throw new DatabaseRefusal("Mark each value with a plain ? and send the values in params, in order.");
      }
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
      tokens.push({ kind: char === "?" ? "value" : char === ";" ? "end" : "other", text: char, at, depth });
      at += 1;
    }
  }
  return tokens;
};

const lengthOfFirst = (tokens: ReadonlyArray<Token>) => {
  const isTrigger = tokens[0]?.text === "CREATE" && tokens[1]?.text === "TRIGGER";
  const end = tokens.findIndex(({ kind, text }, index) =>
    isTrigger
      ? text === "END" && tokens[index - 1]?.kind === "end" && (tokens[index + 1]?.kind ?? "end") === "end"
      : kind === "end",
  );
  if (end === -1) return tokens.length;
  return isTrigger ? end + 1 : end;
};

const verbOf = (tokens: ReadonlyArray<Token>): string => {
  const [first] = tokens;
  if (first?.kind !== "word") return "";
  if (first.text === "EXPLAIN") return verbOf(tokens.slice(tokens[1]?.text === "QUERY" ? 3 : 1));
  if (first.text !== "WITH") return first.text;
  const main = tokens.find(
    ({ kind, text, depth }) => depth === 0 && kind === "word" && (READS.has(text) || ROW_CHANGES.has(text)),
  );
  return main?.text ?? "";
};

const checkUse = (use: Use, verb: string, [first, second]: ReadonlyArray<Token>) => {
  if (use === "read") {
    if (READS.has(verb)) return;
    throw new DatabaseRefusal("A query can only read, so start it with SELECT, WITH or VALUES. Nothing was changed.");
  }
  if (first?.text === "EXPLAIN" || !(ROW_CHANGES.has(verb) || TABLE_CHANGES.has(verb))) {
    throw new DatabaseRefusal(
      "Each statement has to change something: CREATE, ALTER, DROP, INSERT, UPDATE, DELETE, REPLACE, REINDEX or ANALYZE. Reading is for queries, and BEGIN and COMMIT aren't needed.",
    );
  }
  if (verb === "CREATE" && /^TEMP(ORARY)?$/.test(second?.text ?? "")) {
    throw new DatabaseRefusal("Temporary tables aren't kept between calls. Make an ordinary table and drop it later.");
  }
};

const withWholeNumbers = (sql: string, places: ReadonlyArray<number>, params: ReadonlyArray<Value>) => {
  let written = "";
  let from = 0;
  for (const [index, at] of places.entries()) {
    written += sql.slice(from, at) + (Number.isSafeInteger(params[index]) ? "(+CAST(? AS INTEGER))" : "?");
    from = at + 1;
  }
  return written + sql.slice(from);
};

const shapeOf = (sql: string, use: Use) => {
  if (bytesIn(sql) > LONGEST_SQL) {
    throw new DatabaseRefusal(`SQL can be at most ${LONGEST_SQL} bytes. Send the data in params instead.`);
  }
  if (sql.includes("\0")) throw new DatabaseRefusal("SQL can't hold a null character.");
  const tokens = tokensIn(sql);
  const length = lengthOfFirst(tokens);
  const first = tokens.slice(0, length);
  if (first.length === 0) throw new DatabaseRefusal("The SQL is empty.");
  if (tokens.slice(length).some(({ kind }) => kind !== "end")) {
    throw new DatabaseRefusal("Put one statement in each sql.");
  }
  const verb = verbOf(first);
  checkUse(use, verb, first);
  const places = first.filter(({ kind }) => kind === "value").map(({ at }) => at);
  if (places.length > MOST_PARAMS) {
    throw new DatabaseRefusal(
      `A statement takes at most ${MOST_PARAMS} values. For many rows, send one JSON value and read it with json_each(?).`,
    );
  }
  return { sql: sql.slice(0, tokens[length]?.at), verb, places };
};

const isUnsafe = (value: unknown) => Number.isInteger(value) && !Number.isSafeInteger(value);

const isInfinite = (value: unknown) => typeof value === "number" && !Number.isFinite(value);

export const isInexact = (value: Value) =>
  isInfinite(value) || (isUnsafe(value) && Math.abs(Number(value)) <= BIGGEST_WHOLE_NUMBER);

export const statementFor = ({ sql, params }: Command, use: Use): Statement => {
  const { sql: one, verb, places } = shapeOf(sql, use);
  if (places.length !== params.length) {
    throw new DatabaseRefusal(`The SQL has ${places.length} ? marks, but params has ${params.length} values.`);
  }
  if (params.some((value) => typeof value === "string" && bytesIn(value) > BIGGEST_VALUE)) {
    throw new DatabaseRefusal(`One value can be at most ${BIGGEST_VALUE / 1_000_000} MB. Split it up.`);
  }
  const unsafe = params.findIndex(isUnsafe);
  if (unsafe !== -1) {
    throw new DatabaseRefusal(
      `Value ${unsafe + 1} in params is a whole number too large to arrive exactly. Send it as text, such as "100000000000000001", and write CAST(? AS INTEGER) for it.`,
    );
  }
  return { sql: withWholeNumbers(one, places, params), params, verb };
};

export const queryWithoutValues = (sql: string): Statement => {
  const { sql: one, verb, places } = shapeOf(sql, "read");
  return { sql: one, verb, params: places.map(() => null) };
};

export const changesRows = ({ verb }: Statement) => ROW_CHANGES.has(verb);
