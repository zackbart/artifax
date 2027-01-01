# artifax

A private home for the pages, slides, docs, designs and research you make with AI agents.

Agents are good at making a plan, a report, a working prototype or a slide deck. Then it ends up lost in a chat or a
folder. With artifax, an agent saves it once and your team opens it at a link that never changes. When the agent improves
it, the link shows the new one.

You run it on your own Cloudflare account, behind your own sign-in. Everyone on the team can open every page. Nobody
outside can, unless you turn on a public link for that one page.

## What works today

This is early. It runs on your Cloudflare account, or on your own computer while you try it.

- [x] Save a page with its styles, scripts, data and images
- [x] Open it, and see changes arrive without a refresh
- [x] See everything your team has, newest first
- [x] Let agents make, read, change and delete pages
- [x] Let agents look at pictures of what they made, and hear what's broken or cut off
- [x] Comment on any part of a page, and ask an agent to handle the comments
- [x] Make slides, present them full screen and save them as a PDF
- [x] Keep a brand kit: colors, fonts, logos and rules that link live into pages, docs, slides, design boards and research pages
- [x] Compare designs side by side on a board, at any screen size
- [x] Write docs together with agents, saved as plain Markdown
- [x] Keep research: tables of data and any files, which agents fill and search, with a page of its own when you want one
- [x] Fix words and titles yourself, right on the page
- [x] Search every title and the words inside, across the whole team
- [x] Pin the ones everyone needs, so they show first
- [x] Start a new page or deck from a copy
- [x] Delete anything yourself, once artifax has checked you mean it
- [x] List, search and start docs from a dashboard of your own
- [x] Share a page, slides or research with someone outside the team, and stop sharing any time
- [x] Put it online with your team's sign-in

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
  dashboard(["Your own dashboard"])
  guests(["Someone you sent a public link"])

  access -->|open, comment, write, share, delete| artifax
  connecta -->|make, read, change, look, delete| artifax
  dashboard -->|list, search, start docs| artifax
  guests -->|only see that one page| artifax

  artifax["<b>artifax</b><br/>one Cloudflare Worker<br/>shows each page in a locked box on its own web address"]

  artifax --> d1[("<b>D1</b><br/>titles, comments, search,<br/>who made what")]
  artifax --> r2[("<b>R2</b><br/>the files")]
  artifax --> research[("<b>Durable Objects</b><br/>a database for each research")]
  artifax --> browser["<b>Browser Rendering</b><br/>pictures for agents"]
```

Each company gets its own copy of all of this, so nothing is shared between them.

## Put it online

artifax needs two web addresses on your Cloudflare account. Your team uses the first one. The second shows what's inside an
artifact, and it's what people outside the team see when you share a link.

1. In Cloudflare Access, make an application for the first address and allow your team. Leave the second address out.
2. Give artifax these settings. Make the link key a long random secret, because it signs the links to your files.

   | Setting                 | What it is                                                                            |
   | ----------------------- | ------------------------------------------------------------------------------------- |
   | `ARTIFAX_APP_HOST`      | The address your team uses, such as `artifax.example.com`                             |
   | `ARTIFAX_SHARE_HOST`    | The second address, such as `share.example.com`                                       |
   | `ACCESS_TEAM_DOMAIN`    | Your team's address on `cloudflareaccess.com`                                         |
   | `ACCESS_AUD`            | The audience of the application from step 1                                           |
   | `CONNECTA_ACCESS_AUD`   | The audience of your Connecta's Access application                                    |
   | `HQ_ACCESS_AUD`         | Optional. The audience of your own dashboard's Access application, if you connect one |
   | `CONTENT_LINK_KEY`      | At least 32 random characters                                                         |
   | `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account                                                               |
   | `ALCHEMY_STATE_WORKER`  | The name of your Alchemy state store                                                  |

3. `pnpm run deploy:plan` shows what would change, and `pnpm run deploy:prod` does it. Both take `--profile` for the
   Alchemy profile to use.

Each research keeps its tables in a database that lives inside the Worker, so removing the Worker would delete them.
A deploy that would do that stops with an error instead, and so does taking artifax down. Records and files are kept either
way.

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
  description: "Where the team keeps the docs, web pages, slides, design boards, brand kits and research it makes with agents, each at a permanent link",
  fetch: (input, init) => env.ARTIFAX.fetch(input, init),
  auth: {
    type: "caller",
    kind: "cloudflare-access",
    header: "cf-access-jwt-assertion",
    agents: async (_, { principal }) => `agent:${principal.name}`,
  },
  usageGuide: {
    summary: "Read before look_at_artifact: how to see its pictures instead of a stored reference.",
    content: `# Seeing pictures

Through call_tool, pictures over about 24 KB come back as a stored reference. To see them, run a read program that emits
each part of the answer:

    const r = await connecta.call("artifax.look_at_artifact", { id });
    for (const b of r.content) await connecta.emit(b);`,
  },
});
```

The `usageGuide` is there because Connecta stores big answers instead of showing them, and most pictures are big.

## Connect your own dashboard

If your team has its own dashboard, it can list artifacts, search them and start docs over the same kind of private line.
Bind artifax's `HqApi` to it and send ordinary requests to `https://artifax.internal`. It can't reach anything else.

| Request                              | What comes back                                                    |
| ------------------------------------ | ------------------------------------------------------------------ |
| `GET /hq/artifacts?ids=a,b,c`        | `{ artifacts }`, up to 100, leaving out any that no longer exist   |
| `GET /hq/artifacts?q=words&limit=20` | `{ artifacts }`, best match first. Without `q`, the latest changes |
| `POST /hq/docs` with `{ title, id }` | `{ artifact }`, a new empty doc that belongs to whoever asked      |

`id` is optional. Send one so that asking again after a lost answer never makes a second doc: you get the first one back as
it is now, or a refusal if it was deleted or belongs to something that isn't a doc. It is 16 characters, each one of
`abcdefghijkmnpqrstuvwxyz23456789`.

Each artifact has an `id`, `title`, `kind`, `link`, `createdBy`, `updatedAt`, `pinned` and `public`, plus an `excerpt` when
the words were found inside it.

Every request says who is asking: pass on the person's `cf-access-jwt-assertion`, or send `Authorization: Bearer agent:<name>`
for an agent, never both. Set `HQ_ACCESS_AUD` to your dashboard's Access audience so its people are let in.

## Is it safe to open a page an agent made?

Each page runs in a locked box on a separate web address. It can't see your sign-in or your other pages, and it
can't load anything from the rest of the internet except a short list of well-known code libraries and Google Fonts.

Research works the same way. Its page can read its own data and never change it. Files and rows may come from anywhere, so
artifax shows them as text and never lets them run. When you share research, people outside get only what its
`public.json` names, and you see that list before you turn the link on.

## Work on it

`pnpm run check` runs the tests, and `pnpm run verify` tries the real app in a browser. [AGENTS.md](./AGENTS.md) has the
rules, for people and agents alike.

## License

[MIT](./LICENSE)
