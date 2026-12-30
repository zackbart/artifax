import { DurableObject } from "cloudflare:workers";
import type { Column, Page, Rows, Table } from "./model.ts";
import { DatabaseRefusal, type Outcome, outcomeOf } from "./refusal.ts";
import { bytesIn, changesRows, type Command, isInexact, queryWithoutValues, statementFor, type Value } from "./sql.ts";

const MOST_ROWS = 1000;
const MOST_BYTES = 1_000_000;
const ROWS_ON_A_PAGE = 50;
const LONGEST_IN_A_CELL = 200;
const ERASED = "erased";
const NOT_MADE_BY_AGENTS = ["sqlite\\_%", "\\_cf\\_%", "\\_\\_miniflare\\_%"];

class Undo<A> {
  readonly value: A;
  constructor(value: A) {
    this.value = value;
  }
}

export const readOnly = <A>(storage: DurableObjectStorage, read: () => A): A => {
  try {
    storage.transactionSync(() => {
      throw new Undo(read());
    });
  } catch (thrown) {
    if (thrown instanceof Undo) return thrown.value as A;
    throw thrown;
  }
  throw new Error("The read was kept instead of undone");
};

const plain = (value: SqlStorageValue): Value =>
  value instanceof ArrayBuffer ? new Uint8Array(value).toBase64() : value;

const inACell = (value: SqlStorageValue): Value => {
  if (value instanceof ArrayBuffer) return `(${value.byteLength} bytes)`;
  if (typeof value !== "string" || value.length <= LONGEST_IN_A_CELL) return value;
  return `${value.slice(0, LONGEST_IN_A_CELL)}…`;
};

const refuseInexact = (row: Readonly<Record<string, Value>>) => {
  const inexact = Object.keys(row).find((name) => isInexact(row[name] ?? null));
  if (inexact === undefined) return;
  throw new DatabaseRefusal(
    `${inexact} holds a number too large to give exactly. Ask for it as text: CAST(${inexact} AS TEXT).`,
  );
};

const exactly = (name: string) =>
  `iif(typeof(${name}) = 'integer' AND ${name} NOT BETWEEN ${Number.MIN_SAFE_INTEGER} AND ${Number.MAX_SAFE_INTEGER}
    OR ${name} IN (9e999, -9e999),
    CAST(${name} AS TEXT), ${name})`;

const printOf = async (columns: ReadonlyArray<string>, row: ReadonlyArray<SqlStorageValue>) => {
  const whole = new TextEncoder().encode(JSON.stringify([columns, row.map(plain)]));
  return new Uint8Array(await crypto.subtle.digest("SHA-256", whole)).toHex();
};

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

export class ResearchDatabase extends DurableObject {
  #run<A>(work: () => A): Outcome<A> {
    return outcomeOf(() => {
      if (this.ctx.storage.kv.get(ERASED) === true) throw new DatabaseRefusal("This research was deleted.");
      return work();
    });
  }

  #read<A>(work: (sql: SqlStorage) => A): Outcome<A> {
    return this.#run(() => readOnly(this.ctx.storage, () => work(this.ctx.storage.sql)));
  }

  query(command: Command): Outcome<Rows> {
    return this.#read((sql) => {
      const { sql: text, params } = statementFor(command, "read");
      const cursor = sql.exec(text, ...params);
      const columns = cursor.columnNames;
      const repeated = columns.find((name, index) => columns.indexOf(name) !== index);
      if (repeated !== undefined) {
        throw new DatabaseRefusal(`Two columns are called ${repeated}. Name one of them with AS.`);
      }
      const rows: Array<Record<string, Value>> = [];
      let room = MOST_BYTES;
      for (const values of cursor.raw()) {
        const row = Object.fromEntries(columns.map((name, index) => [name, plain(values[index] ?? null)]));
        room -= bytesIn(JSON.stringify(row));
        if (rows.length === MOST_ROWS || room < 0) return { columns, rows, stoppedEarly: true };
        refuseInexact(row);
        rows.push(row);
      }
      return { columns, rows };
    });
  }

  columnsOf(query: string): Outcome<ReadonlyArray<string>> {
    return this.#read((storage) => {
      const { sql, params } = queryWithoutValues(query);
      return storage.exec(sql, ...params).columnNames;
    });
  }

  tables(): Outcome<ReadonlyArray<Table>> {
    return this.#read((sql) => {
      const found = sql.exec<{ name: string }>(
        `SELECT name FROM pragma_table_list
         WHERE schema = 'main' AND type IN ('table', 'view', 'virtual')
         ${NOT_MADE_BY_AGENTS.map(() => "AND name NOT LIKE ? ESCAPE '\\'").join(" ")}
         ORDER BY name`,
        ...NOT_MADE_BY_AGENTS,
      );
      return found.toArray().map(({ name }) => this.#described(name));
    });
  }

  #described(name: string): Table {
    const read = outcomeOf(() => ({ columns: this.#columnsIn(name), rows: this.#rowsIn(name) }));
    return read.ok ? { name, ...read.value } : { name, columns: [], rows: 0, problem: read.message };
  }

  #columnsIn(table: string): ReadonlyArray<Column> {
    return this.ctx.storage.sql
      .exec<{ name: string; type: string }>("SELECT name, type FROM pragma_table_xinfo(?) WHERE hidden <> 1", table)
      .toArray();
  }

  #rowsIn(table: string) {
    return this.ctx.storage.sql.exec<{ rows: number }>(`SELECT count(*) AS rows FROM ${quoted(table)}`).one().rows;
  }

  #seen(table: string, from: number, most: number) {
    const { sql } = this.ctx.storage;
    const all = `SELECT * FROM main.${quoted(table)}`;
    const columns = sql.exec(`${all} LIMIT 0`).columnNames;
    const names = columns.map((_, index) => `c${index}`);
    const rows = sql.exec(
      `WITH seen(${names.join(", ")}) AS (${all} LIMIT ? OFFSET ?) SELECT ${names.map(exactly).join(", ")} FROM seen`,
      most,
      from,
    );
    return { columns, rows: [...rows.raw()] };
  }

  async page(table: string, from: number): Promise<Outcome<Page>> {
    const read = this.#read(() => this.#seen(table, from, ROWS_ON_A_PAGE + 1));
    if (!read.ok) return read;
    const { columns, rows } = read.value;
    const shown = rows.slice(0, ROWS_ON_A_PAGE);
    return {
      ok: true,
      value: {
        columns,
        rows: shown.map((values) => values.map(inACell)),
        prints: await Promise.all(shown.map((values) => printOf(columns, values))),
        hasMore: rows.length > ROWS_ON_A_PAGE,
      },
    };
  }

  async row(table: string, at: number, print: string): Promise<Outcome<ReadonlyArray<Value> | null>> {
    const read = this.#read(() => this.#seen(table, at, 1));
    if (!read.ok) return read;
    const { columns, rows } = read.value;
    const [row = null] = rows;
    const isSame = row !== null && (await printOf(columns, row)) === print;
    return { ok: true, value: isSame ? row.map(plain) : null };
  }

  change(commands: ReadonlyArray<Command>): Outcome<number> {
    const { storage } = this.ctx;
    return this.#run(() =>
      storage.transactionSync(() => {
        let changed = 0;
        for (const command of commands) {
          const statement = statementFor(command, "change");
          storage.sql.exec(statement.sql, ...statement.params).toArray();
          if (changesRows(statement)) changed += storage.sql.exec<{ n: number }>("SELECT changes() AS n").one().n;
        }
        return changed;
      }),
    );
  }

  async erase(): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      await this.ctx.storage.deleteAll();
      this.ctx.storage.kv.put(ERASED, true);
    });
  }
}
