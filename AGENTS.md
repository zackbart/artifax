# Working on artifax

`CLAUDE.md` is a symlink to this file. An artifact is a folder of files: D1 holds the records, R2 the bytes.
Its main file says what it is: `index.html` is a page, `doc.md` a doc, `deck.json` slides, `brand.json` a brand kit,
`board.json` a design board and `research.json` research, which also has a SQLite database (a Durable Object) and a store of
files apart from its page. Everything one kind needs lives in its own folder under `src/kinds/`: what agents are told, how it opens, and
what gets checked.

1. `pnpm run check` runs every static check and test. A pre-push hook runs it too.
2. `pnpm run verify` drives the real app in a browser. Run it when anything a person or an agent can see or call changes.
3. Show the proof. Quote the result and embed the screenshots from `.verify/proof/`, never just "it works".

The [verify skill](.claude/skills/verify/SKILL.md) covers driving the app by hand and adding a journey.

## When something goes wrong twice

Fix the code, then make the mistake impossible at the highest level that works: structure, then a type, then a lint rule
whose message names the fix, then a test. Break the code on purpose to prove the new check fails. Add prose here only when
none of those can decide it.

## What enforces each rule

| Rule                                                                         | Enforced by                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| No comments; a name, type or test says it                                    | `artifax/no-comments`, `tools/rules.test.ts`                                    |
| Storage, server and browser code stay apart                                  | import boundaries in `oxlint.config.ts`                                         |
| Effect never ships to the browser                                            | the same boundaries: `src/web` may only `import type`                           |
| SQL lives in a store                                                         | `no-restricted-properties` on `prepare`                                         |
| Only `sweep.ts` deletes stored bytes                                         | `FileBucket` has no `delete`                                                    |
| Clean-up claims a file before deleting it, so no save can land on it         | `blobs.taken`, the races in `test/store.test.ts`                                |
| People saving at once all land, or hear that they didn't                     | `untilItLands` in `src/server/rewrite.ts`, `test/hand-edits.test.ts`            |
| A save that landed is never reported as failed                               | `NOT_CHECKED` in `src/server/agent.ts`, `test/failing-storage.test.ts`          |
| Saves land whole, and no file is lost or leaked                              | `test/store.model.test.ts`, random sequences and races                          |
| The app origin never serves a page's HTML                                    | `NEVER_A_PAGE` headers on every API response, `test/app.test.ts`                |
| Only `ConnectaApi` serves tools, however someone signed in                   | `src/server/worker.ts`, `test/app.test.ts`                                      |
| People and agents delete the same way, and nobody else can                   | `src/server/removal.ts`, `test/app.test.ts`, `verify/journeys/deleting.spec.ts` |
| Cloudflare never adds scripts to HTML artifax serves                         | `cachedAs` in `src/server/types.ts`, `test/app.test.ts`                         |
| Outsiders open only what has a public link, and off means off at once        | `findPublic` runs on every visit, `test/public-links.test.ts`                   |
| Agents can't make anything public                                            | no tool takes it, `test/public-links.test.ts`                                   |
| Fixing words by hand changes those letters and nothing else                  | `src/server/words.ts`, `test/hand-edits.test.ts`                                |
| Words that can't be found for certain are refused, never guessed             | the same test, `verify/journeys/editing.spec.ts`                                |
| Repeated words are refused once the page has changed since                   | `isAsSeen` in `src/server/hand-edits.ts`, `test/hand-edits.test.ts`             |
| Copies share stored files, and clean-up spares the shared ones               | `NOT_IN_A_COPY` in `store.ts`, `test/store.model.test.ts`                       |
| Connecta says who is calling, and nobody can pretend to be an agent          | `test/identity.test.ts`, with real signed tokens                                |
| What pages may load matches what agents are warned about                     | both read `src/outside.ts`                                                      |
| A pin never moves to a different part that says the same thing               | `verify/journeys/pins.spec.ts`                                                  |
| A comment stays with the ? and # view it was made on                         | `isInView` in `src/bridge/anchor.ts`, `verify/journeys/comments.spec.ts`        |
| The bridge runs before a page's scripts, so none see or swap a click         | `test/comments.test.ts`, `verify/journeys/choosing.spec.ts`                     |
| Words someone hasn't sent are never lost                                     | kept in `use-comments.ts`, `verify/journeys/commenting-together.spec.ts`        |
| A page can't write a comment or read one                                     | `src/web/from-page.ts` checks every message, `verify/journeys/comments.spec.ts` |
| An artifact has one main file, so it never turns into something else         | `src/artifacts/store.ts`, `test/store.test.ts`                                  |
| Every kind says how it opens, what it checks and what agents are told        | `KINDS` in `src/kinds/index.ts` won't compile without it                        |
| One broken slide is named, not blamed on the ones after it                   | `src/kinds/slides`, `test/slides.test.ts`                                       |
| A slide is always 1920 by 1080, on screen and in the PDF                     | `src/kinds/slides/in-page`, `verify/journeys/slides.spec.ts`                    |
| A brand kit can't put anything but colors and fonts in `brand.css`           | `src/kinds/brand/model.ts`, `test/brand.test.ts`                                |
| Linked artifacts serve a brand kit's CSS and assets live, never `brand.json` | `respondBrand` in `src/server/content.ts`, `test/brand.test.ts`                 |
| Deleting a brand kit unlinks artifacts using it instead of breaking them     | `remove` in `src/artifacts/store.ts`, `test/brand.test.ts`                      |
| Only a board can frame an artifact's pages, and they stay sealed             | `scriptInFramedPages` on each kind, `test/board.test.ts`                        |
| A board shows all of a design, and says when it can't                        | `src/kinds/board/in-page/design.ts`, `verify/journeys/looking.spec.ts`          |
| A pin on a design stays with it at every zoom                                | `src/kinds/board/in-page/relay.ts`, `verify/journeys/board.spec.ts`             |
| Agents see the real thing, blank frames and all errors included              | `src/server/camera.ts`, `verify/journeys/looking.spec.ts`                       |
| Writing in a doc changes only the parts someone touched                      | `src/kinds/doc/text`, `test/plain/doc-text.test.ts` with random docs            |
| Two people's changes to a doc both stay, or someone is asked                 | `merge.ts`, `src/server/docs.ts`, `verify/journeys/docs.spec.ts`                |
| A lost reply or a second try never doubles someone's words                   | `landedIn` in `src/kinds/doc/in-page/sync.ts`, `verify/journeys/docs.spec.ts`   |
| A doc's links only open safe addresses, and its HTML shows as text           | `src/kinds/doc/html.ts`, `test/doc.test.ts`                                     |
| Search never misses a save, rename, copy or delete                           | `outOfDate` in `src/search/store.ts`, `test/store.model.test.ts`                |
| Artifacts from before search are found without anyone saving them            | `Search` in `src/server/search.ts`, `test/migrations.test.ts`                   |
| Every kind says which of its words people read, so code isn't found          | `words` on each kind, `test/search.test.ts`                                     |
| The dashboard's line lists, searches and starts docs, nothing else           | `HqApi` in `src/server/worker.ts`, `test/hq.test.ts`, `test/identity.test.ts`   |
| `edit_artifact` changes words found exactly once, or nothing at all          | `edited` in `src/server/agent.ts`, `test/doc.test.ts`                           |
| Nobody outside the team gets the doc editor                                  | `editor` in `src/server/content.ts`, `verify/journeys/docs.spec.ts`             |
| Something that didn't load says so and tries again, online or not            | defaults in `src/web/loading.ts`, `verify/journeys/finding.spec.ts`             |
| Pages read only their own research, and can't change it                      | `src/server/research-pages.ts`, `verify/journeys/research-boundary.spec.ts`     |
| Every research read is undone, so a query can't write                        | `readOnly` in `src/research/database.ts`, `test/research-pages.test.ts`         |
| Outsiders get only the queries and files `public.json` names                 | `Research.ask` and `mayOpen`, `test/research-pages.test.ts`                     |
| A person sees what outsiders will get before sharing research                | `what-people-get.tsx`, `verify/journeys/research.spec.ts`                       |
| Research never gives or takes a rounded whole number                         | `isInexact` in `src/research/sql.ts`, `test/research.test.ts`                   |
| Only a path that ends in a slash deletes or shares a folder                  | `isNamedBy`, `test/research.test.ts`, `test/research-pages.test.ts`             |
| Research files sent together all land, or none do                            | `land` in `src/research/store.ts`, `test/research.test.ts`                      |
| An upload that came too late still gets cleaned up                           | `keepFindable` in `src/research/store.ts`, `test/research.test.ts`              |
| A change reads all its files as they were at one moment                      | `find` in `src/research/store.ts`, `test/research.test.ts`                      |
| Folders list before files, and paging never skips or repeats one             | `list` in `src/research/store.ts`, `test/research.test.ts`                      |
| A row someone opens is the one they saw, or they hear it moved               | `printOf` in `src/research/database.ts`, `verify/journeys/research.spec.ts`     |
| The parts of a long file are always of one version                           | `placeIn` in `src/server/agent.ts`, `test/research.test.ts`                     |
| A download that resumes never joins two versions                             | `partIn` and `download` in `research-pages.ts`, `test/research.test.ts`         |
| Asking for the same new doc twice makes one, even after a delete             | `deleted_artifacts`, `create` in `src/artifacts/store.ts`, `test/hq.test.ts`    |
| Research is only shared once it has a page of its own                        | `HAS_A_PAGE` in `src/artifacts/store.ts`, `test/research.test.ts`               |
| Stored files never run, and most only download                               | `src/server/research-pages.ts`, `test/research.test.ts`                         |
| Deleted research stays deleted, late writes and uploads included             | `ERASED` in `database.ts`, `databases_to_erase`, `test/research.test.ts`        |
| No deploy can drop the research databases                                    | `RemovalPolicy.protect` on the Worker, `tools/deploy.test.ts`                   |
| The bridge put in people's pages stays tiny                                  | `src/bridge` may only `import type` from elsewhere                              |
| Pages reach only their own files and a short library list                    | `verify/journeys/locked-down.spec.ts`                                           |
| Going online needs a sign-in, two addresses and a real link key              | `deploy/artifax.run.ts` refuses without them, `tools/deploy.test.ts`            |
| `dev/worker.ts` skips sign-in but only answers on localhost                  | its origins are built from `localhost` and `127.0.0.1`                          |
| Only `src/web/ui` uses Base UI or bare form elements                         | import boundaries and `react/forbid-elements`                                   |
| No real email addresses in this public repo                                  | `tools/rules.test.ts`                                                           |

## Judgment calls

- artifax looks plain on purpose: the system font, white, soft grays and one dark button. It belongs to artifax's own screens. Never add styles, scripts or a logo to someone's page.
- Anyone on the team can change or delete any artifact. Deleting asks first. It still shows who created it.
- Pins and outlines are drawn over the page by artifax, never inside it. `src/bridge` only reports where things are.
- Agents look at comments only when a person asks. Nothing in a tool result should nudge them to.
- Slides are pages, not a second product: comments, links and saving work the same. Anything only slides need lives in
  `src/kinds/slides`.
- People fix words on pages and slides, and agents do the rest. Docs are the exception: people write those too. Either way it
  goes through the same save as an agent's, so neither can overwrite the other.
- `doc.md` is the doc. Everything the editor can do has to be plain Markdown an agent can read, or it doesn't go in.
- A doc never reloads under someone. Other people's changes arrive in place, with a moment to undo them.
- A board shows whole pages side by side. Agents change the designs. People compare, comment and fix words, never move things.
- Artifacts may optionally link to a brand kit so changes to the kit show up live across pages, docs, slides, boards and research pages. Brand kits stay simple: standard roles (background, text, accent, heading and body fonts) plus named values.
- A template is just an artifact you copy. Don't add a separate kind.
- Someone with a public link sees the page and nothing of artifax: no names, comments or bridge. Slides add their own two
  buttons, because nothing else could present them.
- A pinned artifact is pinned for the whole team, whoever made it. It has nothing to do with the pins on comments.
- Research is a plain place for tables and files. Agents choose the tables, and a page can show them any way at all. Saved
  views, notes, undo and writing from pages were left out on purpose.
- Rows never show up in search. Search covers titles and page text.
- artifax doesn't know about clients, folders or tags. A dashboard that does keeps its own list of artifact ids.
- There is no version history, on purpose.
- Tool descriptions and errors in `src/server/agent.ts` and `model.ts` are the only manual an agent gets. Say what to do next.
- Connecta decides who may use artifax through it. artifax only checks who they are.
- Use neutral names in code, tests and docs, never a real company, client or person.
- Copy a pattern only if you would want it everywhere. Delete what you replace in the same change.
