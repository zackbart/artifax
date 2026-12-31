import { ENTRY_PATH, RESEARCH_PATH } from "../../artifacts/main-file.ts";
import { DATA_FOLDER } from "../../artifacts/model.ts";
import { isHtml, type Kind, pathsOf } from "../kind.ts";
import { page } from "../page.ts";
import { problemsIn } from "../problems.ts";
import { EXAMPLE, PUBLIC_PATH } from "./public.ts";

const HELPER = "/research.js";

export const research: Kind = {
  guide: `For research, ${RESEARCH_PATH} holds {}. Research has a SQLite database of its own and a store for any number of files, up to 90 MB each. Design whatever tables suit it. First create the artifact with ${RESEARCH_PATH}, with or without its page, then use change_research to make tables and load rows, and add_research_files for documents, photos and raw data. People can already look through all of it, without a page.

To show research your own way, add ${ENTRY_PATH} and any other files, as many pages, scripts and styles as you like, built apps included. In a built app use relative addresses, and keep its place in the address with ? or #, because the path can't change. Every HTML file gets a research object before its own scripts run:
- const { rows } = await research.query("SELECT name, price FROM roofers WHERE price > ?", [100]) gives rows as objects such as { name, price }, at most 1,000 at a time.
- const { folders, files } = await research.files({ folder: "photos" }) lists stored files, 100 at a time. It also takes search, and after for the next ones.
- research.file("photos/oak-street.jpg") is the address of a stored file, for an img, a link or fetch. In ${ENTRY_PATH}, <img src="${DATA_FOLDER}/files/photos/oak-street.jpg"> works too.
Pages can only read. Rows and stored files may hold text from anywhere, so put them on the page with textContent, never innerHTML.

Only a person can turn on a public link, and it needs ${ENTRY_PATH}. People outside then get the page but no data, unless ${PUBLIC_PATH} says what they may use, like this: ${EXAMPLE}. In files, report.pdf shares only that file, and photos/ with its slash shares the folder and anything added to it later. The page asks by name, research.query("by-town", ["Ashford"]), which works the same for the team. People outside can't send SQL or list files, so a page meant for them uses only named queries, and gets file paths from a table. Name the columns instead of SELECT *, so a column added later stays private. If it already has a publicLink, a change to ${PUBLIC_PATH} or its tables is seen right away, so ask the person first.`,
  assets: [HELPER],
  makes: [],
  make: () => "",
  sources: (paths) => [RESEARCH_PATH, ENTRY_PATH, PUBLIC_PATH].filter((path) => paths.includes(path)),
  isFragment: () => false,
  isHidden: (path) => path === RESEARCH_PATH || path === PUBLIC_PATH,
  helper: HELPER,
  view: page.view,
  words: page.words,
  problems: async (opened) => {
    const saved = new Set(pathsOf(opened));
    const isStored = (path: string) => path.startsWith(`${DATA_FOLDER}/`);
    const pages = [...opened.texts].filter(([path]) => isHtml(path));
    const found = pages.map(([path, html]) =>
      problemsIn(path, new Response(html), { has: (wanted) => saved.has(wanted) || isStored(wanted) }),
    );
    return (await Promise.all(found)).flat();
  },
};
