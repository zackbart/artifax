# artifax

A private home for the pages, slides, docs and designs you make with AI agents.

Agents are good at making a plan, a report, a working prototype or a slide deck. Then it ends up lost in a chat or a
folder. With artifax, an agent saves it once and your team opens it at a link that never changes. When the agent improves
it, the link shows the new one.

You run it on your own Cloudflare account, behind your own sign-in. Everyone on the team can open every page. Nobody
outside can, unless you turn on a public link for that one page.

## What works today

This is early, and it only runs on your own computer so far.

- [x] Save a page with its styles, scripts, data and images
- [x] Open it, and see changes arrive without a refresh
- [x] See everything your team has, newest first
- [x] Let agents make, read, change and delete pages
- [x] Let agents look at pictures of what they made, and hear what's broken or cut off
- [x] Comment on any part of a page, and ask an agent to handle the comments
- [x] Make slides, present them full screen and save them as a PDF
- [x] Keep a brand kit: colors, fonts, logos and rules that agents bring into new work
- [x] Compare designs side by side on a board, at any screen size
- [x] Write docs together with agents, saved as plain Markdown
- [x] Fix words and titles yourself, right on the page
- [x] Start a new page or deck from a copy
- [x] Share a page or slides with someone outside the team, and stop sharing any time
- [ ] Put it online with your team's sign-in

## Try it

You need [Node](https://nodejs.org) 24 or newer and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm run app up
```

It prints two links: the list, and a sample page. `pnpm run app down` stops it.

## Connect your agents

Agents reach artifax through [Connecta](https://github.com/zackbart/connecta), over a private line inside your Cloudflare
account. Nobody signs in twice: a page someone's agent makes belongs to that person, and an agent with its own name shows as
itself. Agents have no public address to call.

Bind artifax's `ConnectaApi` to your Connecta as `ARTIFAX`, set `CONNECTA_ACCESS_AUD` on artifax to Connecta's Access
audience, and add this connector:

```ts
remoteMcp("artifax", {
  url: "https://artifax.internal/agent/mcp",
  title: "artifax",
  description: "Where the team keeps the docs, web pages, slides, design boards and brand kits it makes with agents, each at a permanent link",
  fetch: (input, init) => env.ARTIFAX.fetch(input, init),
  auth: {
    type: "caller",
    kind: "cloudflare-access",
    header: "cf-access-jwt-assertion",
    agents: async (_, { principal }) => `agent:${principal.name}`,
  },
});
```

## Is it safe to open a page an agent made?

Each page runs in a locked box on a separate web address. It can't see your sign-in, your other pages or the rest of the
internet. The one exception is a short list of well-known code libraries and Google Fonts.

## Work on it

`pnpm run check` runs the tests, and `pnpm run verify` tries the real app in a browser. [AGENTS.md](./AGENTS.md) has the
rules, for people and agents alike.

## License

[MIT](./LICENSE)
