# Working on artifax

`CLAUDE.md` is a symlink to this file. `pnpm run check` must pass before work is done.

- `src/artifacts` is storage. An artifact is a folder of files: D1 holds the records, R2 the bytes. There is no version
  history. A save replaces files in one D1 batch guarded by `save_token`, so it lands whole or not at all.
- R2 objects are deleted only by `sweep`, after their `blobs.expires_at`. Never delete one inline.
- Page content is untrusted. It is served only from the content origin, sandboxed without `allow-same-origin`, through a
  signed link to one artifact. Never serve it from the app origin.
- `src/web` is React. Import only types from server modules there, so Effect stays out of the browser bundle.
- `dev/worker.ts` skips sign-in. Never deploy it.
- Use neutral names (`alice@example.com`) in code, tests and docs.
