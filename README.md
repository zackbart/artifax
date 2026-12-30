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

## How it fits together

```mermaid
flowchart TB
  team(["Your team"]) --> access["<b>Cloudflare Access</b><br/>your sign-in"]
  agents(["Your AI agents"]) --> connecta["<b>Connecta</b><br/>says who is calling"]
  guests(["Someone you sent a public link"])

  access -->|open, comment, write, share| artifax
  connecta -->|make, read, change, look| artifax
  guests -->|only see that one page| artifax

  artifax["<b>artifax</b><br/>one Cloudflare Worker<br/>shows each page in a locked box on its own web address"]

  artifax --> d1[("<b>D1</b><br/>titles, comments,<br/>who made what")]
  artifax --> r2[("<b>R2</b><br/>the files")]
  artifax --> browser["<b>Browser Rendering</b><br/>pictures for agents"]
```

Each company gets its own copy of all of this, so nothing is shared between them.

## Put it online

artifax needs two web addresses on your Cloudflare account. Your team uses the first one. The second shows what's inside an
artifact, and it's what people outside the team see when you share a link.

1. In Cloudflare Access, make an application for the first address and allow your team. Leave the second address out.
2. Give artifax these settings. Make the link key a long random secret, because it signs the links to your files.

   | Setting                 | What it is                                                |
   | ----------------------- | --------------------------------------------------------- |
   | `ARTIFAX_APP_HOST`      | The address your team uses, such as `artifax.example.com` |
   | `ARTIFAX_SHARE_HOST`    | The second address, such as `share.example.com`           |
   | `ACCESS_TEAM_DOMAIN`    | Your team's address on `cloudflareaccess.com`             |
   | `ACCESS_AUD`            | The audience of the application from step 1               |
   | `CONNECTA_ACCESS_AUD`   | The audience of your Connecta's Access application        |
   | `CONTENT_LINK_KEY`      | At least 32 random characters                             |
   | `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account                                   |
   | `ALCHEMY_STATE_WORKER`  | The name of your Alchemy state store                      |

3. `pnpm run deploy:plan` shows what would change, and `pnpm run deploy:prod` does it. Both take `--profile` for the
   Alchemy profile to use.

Taking artifax down keeps its records and files.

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

Each page runs in a locked box on a separate web address. It can't see your sign-in or your other pages, and it
can't load anything from the rest of the internet except a short list of well-known code libraries and Google Fonts.

## Work on it

`pnpm run check` runs the tests, and `pnpm run verify` tries the real app in a browser. [AGENTS.md](./AGENTS.md) has the
rules, for people and agents alike.

## License

[MIT](./LICENSE)
