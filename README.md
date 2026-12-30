# artifax

A home for pages your agents make. An agent saves a folder of files, and your team opens it at a link that never changes.

Early work: saving, opening and listing pages run locally. The agent connection, comments and a deployment guide come next.

## Run it locally

```sh
pnpm install
pnpm run dev
```

Open <http://localhost:8790>. Pages load from `127.0.0.1`, which stands in for the separate content domain.

## Work on it

```sh
pnpm run check    # types, lint, formatting, unused code and tests
pnpm run verify   # drives the real app in a browser and saves screenshots to .verify/proof
```

[AGENTS.md](./AGENTS.md) lists the rules and what enforces each one.

## License

MIT
