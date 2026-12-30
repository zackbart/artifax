import { defineConfig } from "oxlint";

const nodeModules = {
  regex: "^node:",
  message: "src/ runs on Cloudflare Workers and in the browser. Use a Web API instead.",
};

const localOnly = {
  regex: "(^|/)(dev|test|tools|verify)/",
  message: "Nothing in src/ may import local-only code. dev/ skips sign-in.",
};

const ELSEWHERE = "(api|artifacts/|author|bridge/|comments/|frame|kinds/|outside|research/|search/|server/|web/)";

interface Pattern {
  regex: string;
  message: string;
  allowTypeImports?: boolean;
}

const boundary = (...patterns: Array<Pattern>): ["error", { patterns: Array<Pattern> }] => [
  "error",
  { patterns: [nodeModules, localOnly, ...patterns] },
];

const browserOnly = {
  regex: "^(effect(/|$)|(\\.\\./)+(api|artifacts/|kinds/|research/|search/|server/))",
  message: "Use `import type`. Importing server code here ships Effect to the browser.",
  allowTypeImports: true,
};

const wallClock = [
  { object: "Date", property: "now", message: "Use Effect's Clock.currentTimeMillis, so tests can move time." },
];

const fiberStarters = ["runPromise", "runPromiseExit", "runSync", "runSyncExit", "runFork", "runCallback"].map(
  (property) => ({ object: "Effect", property, message: "Only src/server/app.ts runs effects. Return the effect." }),
);

const rawSql = [
  { property: "prepare", message: "SQL lives in a store.ts or sweep.ts file. Add a method to the store and call it." },
];

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "promise", "vitest"],
  jsPlugins: ["./tools/no-comments.mjs"],
  categories: { correctness: "error" },
  rules: {
    "artifax/no-comments": "error",
    "eqeqeq": ["error", "always", { null: "ignore" }],
    "no-console": "error",
    "no-empty": "error",
    "no-useless-return": "error",
    "prefer-const": "error",
    "preserve-caught-error": "error",
    "typescript/ban-ts-comment": [
      "error",
      { "ts-expect-error": "allow-with-description", "ts-ignore": true, "ts-nocheck": true },
    ],
    "typescript/consistent-type-imports": "error",
    "typescript/no-explicit-any": "error",
    "vitest/expect-expect": ["error", { assertFunctionNames: ["expect", "fc.assert"] }],
    "vitest/no-commented-out-tests": "error",
    "vitest/no-disabled-tests": "error",
    "vitest/no-focused-tests": "error",
    "vitest/no-identical-title": "error",
  },
  overrides: [
    {
      files: ["src/**"],
      rules: {
        "no-restricted-imports": boundary(),
        "no-restricted-properties": ["error", ...wallClock, ...fiberStarters, ...rawSql],
      },
    },
    {
      files: ["src/*/store.ts", "src/*/sweep.ts"],
      rules: { "no-restricted-properties": ["error", ...wallClock, ...fiberStarters] },
    },
    {
      files: ["src/artifacts/**"],
      rules: {
        "no-restricted-imports": boundary({
          regex: "^\\.\\./" + ELSEWHERE,
          message: "Storage knows nothing about the API, the server or the browser. Pass what it needs as an argument.",
        }),
      },
    },
    {
      files: ["src/comments/**"],
      rules: {
        "no-restricted-imports": boundary({
          regex: "^\\.\\./(artifacts/(store|sweep)|api|author|bridge|frame|server|web)",
          message:
            "Comments may use artifacts/model.ts and artifacts/attempt.ts, and nothing else outside their folder.",
        }),
      },
    },
    {
      files: ["src/search/**"],
      rules: {
        "no-restricted-imports": boundary({
          regex: "^\\.\\./(artifacts/(store|sweep)|api|author|bridge|comments|frame|kinds|server|web)",
          message:
            "Search only keeps and finds words. src/server/search.ts reads the artifacts and passes the words in.",
        }),
      },
    },
    {
      files: ["src/research/**"],
      rules: {
        "no-restricted-imports": boundary({
          regex: "^\\.\\./(artifacts/(store|sweep)|api|author|bridge|comments|frame|kinds|search|server|web)",
          message:
            "Research only keeps rows and files. src/server/research.ts decides who may read what and passes it in.",
        }),
      },
    },
    {
      files: ["src/kinds/**"],
      rules: {
        "no-restricted-imports": boundary({
          regex:
            "/(api|bridge|comments|research/(database|refusal|sql|store|sweep)|search|server|web|in-page)|/artifacts/(store|sweep)",
          message: "A kind only reads files and writes a page. Storage and serving stay in src/server.",
        }),
      },
    },
    {
      files: ["src/bridge/**", "src/kinds/*/in-page/**"],
      rules: {
        "no-restricted-properties": "off",
        "no-restricted-imports": boundary({
          regex: "^(\\.\\./|[^.])",
          message: "The bridge runs inside people's pages, so it stays tiny. Use `import type`, or write it here.",
          allowTypeImports: true,
        }),
      },
    },
    {
      files: ["src/kinds/doc/in-page/**"],
      rules: {
        "no-restricted-properties": "off",
        "no-restricted-imports": boundary({
          regex: "^(effect(/|$)|\\.\\./(kind|page|\\.\\./[^.]))|^(\\.\\./){3}" + ELSEWHERE,
          message: "The doc editor may use its libraries and ../text. Use `import type` for the rest.",
          allowTypeImports: true,
        }),
      },
    },
    {
      files: ["src/kinds/doc/text/**"],
      rules: {
        "no-restricted-imports": boundary({
          regex: "^(effect(/|$)|\\.\\./)",
          message: "The server and the browser both read docs with this folder, so it depends on nothing else here.",
        }),
      },
    },
    {
      files: ["src/server/**"],
      rules: {
        "no-restricted-imports": boundary({
          regex: "/web/",
          message: "The server never imports browser code. Move what both need to a file directly under src/.",
        }),
      },
    },
    {
      files: ["src/web/**"],
      plugins: ["react", "jsx-a11y"],
      rules: {
        "react/forbid-elements": [
          "error",
          {
            forbid: ["button", "dialog", "input", "select", "textarea"].map((element) => ({
              element,
              message: "Use the component in src/web/ui, or add one there on top of Base UI.",
            })),
          },
        ],
        "react/exhaustive-deps": "error",
        "react/rules-of-hooks": "error",
        "no-restricted-properties": "off",
        "no-restricted-imports": boundary(browserOnly, {
          regex: "^@base-ui/",
          message: "Only src/web/ui uses Base UI directly. Use the component there, or add one.",
        }),
      },
    },
    {
      files: ["src/web/ui/**"],
      plugins: ["react", "jsx-a11y"],
      rules: { "no-restricted-imports": boundary(browserOnly), "react/forbid-elements": "off" },
    },
    { files: ["tools/**", "verify/**"], rules: { "no-console": "off" } },
    { files: ["verify/fixtures.ts"], rules: { "no-empty-pattern": "off" } },
  ],
});
