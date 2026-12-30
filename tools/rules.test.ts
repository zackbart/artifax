import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..");

const refused = [
  ["a comment", "src/server/a.ts", "// loads the user\nexport const a = 1;"],
  ["a doc comment", "src/server/b.ts", "/** Loads the user. */\nexport const b = 1;"],
  ["a JSX comment", "src/web/c.tsx", "export const C = () => <p>{/* todo */}</p>;"],
  ["a comment in a test", "test/d.test.ts", "// waits a bit\nexport const d = 1;"],
  ["an Upstream comment with no link", "src/server/e.ts", "// Upstream: D1 is odd\nexport const e = 1;"],
  ["a suppression with no reason", "src/server/f.ts", "// oxlint-disable-next-line eqeqeq\nexport const f = 1;"],
  [
    "storage that imports the server",
    "src/artifacts/g.ts",
    'import { x } from "../server/app.ts";\nexport const g = x;',
  ],
  ["src that imports dev", "src/server/h.ts", 'import dev from "../../dev/worker.ts";\nexport const h = dev;'],
  ["src that imports Node", "src/server/i.ts", 'import { readFile } from "node:fs";\nexport const i = readFile;'],
  ["a browser file that runs server code", "src/web/j.ts", 'import { Api } from "../api.ts";\nexport const j = Api;'],
  ["Effect in the browser", "src/web/k.ts", 'import { Effect } from "effect";\nexport const k = Effect;'],
  ["the system clock", "src/server/l.ts", "export const l = Date.now();"],
  ["SQL outside a store", "src/server/m.ts", 'export const m = (db: D1Database) => db.prepare("SELECT 1");'],
  ["an effect run inside storage", "src/artifacts/store.ts", "export const n = Effect.runPromise(Effect.void);"],
  ["a server that imports the browser", "src/server/o.ts", 'import { x } from "../web/time.ts";\nexport const o = x;'],
  [
    "comments that import another store",
    "src/comments/u.ts",
    'import { x } from "../artifacts/store.ts";\nexport const u = x;',
  ],
  [
    "search that reads artifacts itself",
    "src/search/x.ts",
    'import { x } from "../artifacts/store.ts";\nexport const y = x;',
  ],
  [
    "a database that decides who may read it",
    "src/research/y.ts",
    'import { x } from "../kinds/research/public.ts";\nexport const y = x;',
  ],
  ["a kind that reads a database", "src/kinds/z.ts", 'import { x } from "../research/store.ts";\nexport const z = x;'],
  ["a library in the bridge", "src/bridge/v.ts", 'import { x } from "effect";\nexport const v = x;'],
  ["a bare button", "src/web/r.tsx", 'export const R = () => <button type="button">Go</button>;'],
  ["Base UI outside src/web/ui", "src/web/s.ts", 'export { Button } from "@base-ui/react/button";'],
] as const;

const allowed = [
  [
    "a linked upstream constraint",
    "src/server/p.ts",
    "// Upstream: https://example.com/issue/1 needs a string\nexport const p = 1;",
  ],
  ["browser types from the server", "src/web/q.ts", 'import type { Api } from "../api.ts";\nexport type Q = Api;'],
  ["Base UI in src/web/ui", "src/web/ui/t.ts", 'export { Button } from "@base-ui/react/button";'],
  ["a bare text area in src/web/ui", "src/web/ui/w.tsx", "export const W = () => <textarea />;"],
  ["SQL in a store", "src/comments/store.ts", 'export const r = (db: D1Database) => db.prepare("SELECT 1");'],
] as const;

let directory: string;
let flagged: Set<string>;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "artifax-rules-"));
  await cp(join(ROOT, "oxlint.config.ts"), join(directory, "oxlint.config.ts"));
  await cp(join(ROOT, "tools/no-comments.mjs"), join(directory, "tools/no-comments.mjs"));
  await symlink(join(ROOT, "node_modules"), join(directory, "node_modules"));
  for (const [, path, code] of [...refused, ...allowed]) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), `${code}\n`);
  }
  const run = promisify(execFile)(join(ROOT, "node_modules/.bin/oxlint"), ["--format", "json", "src", "test"], {
    cwd: directory,
  });
  const { stdout } = await run.catch((failure: { stdout: string }) => failure);
  const { diagnostics }: { diagnostics: Array<{ filename: string }> } = JSON.parse(stdout);
  flagged = new Set(diagnostics.map(({ filename }) => filename));
}, 30_000);

afterAll(() => rm(directory, { recursive: true }));

describe("lint", () => {
  test.each(refused)("refuses %s", (_, path) => expect(flagged).toContain(path));
  test.each(allowed)("allows %s", (_, path) => expect(flagged).not.toContain(path));
});

test("no real email address, CSS comment or SQL comment gets in", async () => {
  const { stdout } = await promisify(execFile)("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: ROOT,
  });
  const files = stdout.split("\n").filter((file) => file !== "" && file !== "pnpm-lock.yaml" && file !== "CLAUDE.md");
  const problems = await Promise.all(
    files.map(async (file) => {
      const text = await readFile(join(ROOT, file), "utf8").catch(() => "");
      const emails = [...text.matchAll(/[\w.+-]+@([\w-]+\.)+[a-z]{2,}/gi)].map(([email]) => email);
      const real = emails.filter((email) => !/@example\.(com|net|org)$/.test(email));
      const comments = file.endsWith(".css") ? text.match(/\/\*.*/g) : file.endsWith(".sql") ? text.match(/--.*/g) : [];
      return [...real, ...(comments ?? [])].map((problem) => `${file}: ${problem}`);
    }),
  );
  expect(problems.flat()).toEqual([]);
});
