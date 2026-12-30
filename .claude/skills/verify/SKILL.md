---
name: verify
description: Drive the real artifax app and capture proof. Use before calling any visible or callable change done, to reproduce a bug, or to look at the app.
---

# Verify artifax

`verify/journeys/` is the map of what artifax does. Each test there is one thing a person or an agent relies on.

## Prove a change

1. Find the journey your change affects. If none covers it, add one next to its neighbors, using `agent`, `page` and
   `proof("name")` from `verify/fixtures.ts`.
2. For a bug, write the journey first and watch it fail for the right reason.
3. Run `pnpm run verify`, or `pnpm run verify stay-current` for one file. Each worker gets its own build, port and data, so
   runs never touch each other or `pnpm run dev`.
4. Look at the screenshots in `.verify/proof/<journey>/`. A pass only proves what the journey asserts.
5. On a failure, read `.verify/failures/<journey>/error-context.md` before changing anything.

A journey goes through the real page and the real API, asserts what a person would see, and takes its proof after the action.
The app logging an error fails it. If a journey expects one, take it out of `appErrors` and assert on it.

## Drive it by hand

```sh
pnpm run app up      # starts a private copy with sample pages, or rebuilds the running one after a browser change
pnpm run app status
pnpm run app down    # always do this when finished
```

Point a separate headless browser session at the printed address. Server changes reload by themselves. Send
`x-dev-user: bob@example.com` to act as someone else.
