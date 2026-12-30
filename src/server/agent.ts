import { Effect, Layer, Schema, Semaphore } from "effect";
import { McpProtocol, McpServer, Tool, Toolkit } from "effect/ai";
import { Viewer } from "../api.ts";
import {
  type Artifact,
  ArtifactNotFound,
  Busy,
  EditRefused,
  FileNotFound,
  InvalidSave,
  NotText,
  SaveConflict,
  UploadExpired,
} from "../artifacts/model.ts";
import { KIND_NAMES, MAIN_FILES } from "../artifacts/main-file.ts";
import { checkChange, checkNew } from "../artifacts/checks.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { textIn } from "../artifacts/text.ts";
import { writerName } from "../author.ts";
import { InvalidComment, type Thread, ThreadNotFound } from "../comments/model.ts";
import { CommentStore } from "../comments/store.ts";
import { type Browser, takePictures } from "./camera.ts";
import { Content } from "./content.ts";
import { openFile, openWhole } from "./open-file.ts";
import { rewriteIn } from "./rewrite.ts";
import { Search } from "./search.ts";
import { authorLabel, summaryIn, withExcerpt } from "./summary.ts";
import { GUIDES, KINDS } from "../kinds/index.ts";
import { isHtml } from "../kinds/kind.ts";
import { BIGGEST_FILE, MOST_FOUND } from "../limits.ts";

export const AGENT_PATH = "/agent/mcp";

const EVERY_KIND = MAIN_FILES.map((path) => `${path} for ${KIND_NAMES[path]}`).join(", or ");

const INSTRUCTIONS = `artifax keeps web pages, docs and slides for a team. An artifact is a folder of files at a link that never changes. Its main file says what it is: ${EVERY_KIND}. Everyone on the team can open and change every artifact. Nobody outside can open one unless it has a publicLink, which only a person can turn on or off, in artifax. People outside see each change to it right away.

A brand kit holds a brand's colors, fonts, logos and voice. When someone names a brand, look for its kit with search_artifacts, read brand.json and brand.css, which artifax makes from it, and follow them. Copy brand.css, its font files and the logos you need into the new artifact, at the same paths, and use the names in brand.css instead of writing the values again. Later changes to the kit don't reach what was already made.

After creating or updating one, fix anything listed in problems, look at it with look_at_artifact if its looks changed, then give the person its link.`;

const FILES = `Each file is a relative path with its text, an upload from create_upload_link, or the artifact to copy it from. Link between files with relative paths such as css/site.css. Pages run scripts, but can't call the internet or load anything from outside except libraries from cdnjs, jsDelivr and unpkg, and Google Fonts. Save images and data as files.`;

const MOST_EDITS = 50;
const USUALLY_FOUND = 20;
const LONGEST_READ = 2_000_000;

const Id = Schema.String.annotate({ description: "The artifact's id, which is also the last part of its link" });
const Path = Schema.String.annotate({ description: "A relative path such as css/site.css" });

const IncomingFile = Schema.Union([
  Schema.Struct({ path: Path, text: Schema.String.annotate({ description: "The whole file" }) }),
  Schema.Struct({ path: Path, upload: Schema.String.annotate({ description: "The upload that came back" }) }),
  Schema.Struct({
    path: Path,
    from: Schema.String.annotate({ description: "The id of another artifact to copy this file from" }),
    file: Schema.optionalKey(Path).annotate({ description: "Its path there, if that's different" }),
  }),
]);

const Summary = Schema.Struct({
  id: Id,
  title: Schema.String,
  kind: Schema.Literals(Object.values(KIND_NAMES)),
  link: Schema.String,
  save: Schema.Int.annotate({ description: "Goes up by one with every save. Pass it as basedOn when you update." }),
  createdBy: Schema.String,
  createdAt: Schema.String,
  updatedBy: Schema.String,
  updatedAt: Schema.String,
  pinned: Schema.Boolean.annotate({ description: "Pinned ones show first for the whole team" }),
  publicLink: Schema.optionalKey(Schema.String).annotate({
    description: "Anyone with this link can see the artifact, including people outside the team",
  }),
});

const Saved = Schema.Struct({
  ...Summary.fields,
  problems: Schema.Array(Schema.String).annotate({
    description: "It was saved, but these will look broken to a person. Fix them with another update.",
  }),
});

class TooBigToRead extends Schema.TaggedError<TooBigToRead>()("TooBigToRead", { path: Schema.String }) {
  override get message() {
    return `${this.path} is over ${LONGEST_READ / 1_000_000} MB, which is too long to read here.`;
  }
}

class CannotLook extends Schema.TaggedError<CannotLook>()("CannotLook", { message: Schema.String }) {}

const ListArtifacts = Tool.make("list_artifacts", {
  description: "List every artifact on the team, newest change first.",
  success: Schema.Struct({ artifacts: Schema.Array(Summary) }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const SearchArtifacts = Tool.make("search_artifacts", {
  description:
    "Find artifacts by their titles and the words people read in them, best match first. It covers the whole team's artifacts. Every word has to be there, and the start of a word is enough, so send one or two telling words instead of a sentence.",
  parameters: Schema.Struct({
    words: Schema.String,
    limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MOST_FOUND }))).annotate({
      description: `How many to return. It's ${USUALLY_FOUND} if you leave it out.`,
    }),
  }),
  success: Schema.Struct({
    artifacts: Schema.Array(
      Schema.Struct({
        ...Summary.fields,
        excerpt: Schema.optionalKey(Schema.String).annotate({ description: "The part where the words are" }),
      }),
    ),
    note: Schema.optionalKey(Schema.String),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const PinArtifact = Tool.make("pin_artifact", {
  description:
    "Pin an artifact so it shows first for the whole team, or unpin it. Only do this when a person asks, because everyone sees it.",
  parameters: Schema.Struct({ id: Id, pinned: Schema.Boolean.annotate({ description: "false unpins it" }) }),
  success: Summary,
  failure: ArtifactNotFound,
})
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

const ReadArtifact = Tool.make("read_artifact", {
  description:
    "See an artifact's files, and the text of the ones you name in paths. Always read a file before you change it.",
  parameters: Schema.Struct({
    id: Id,
    paths: Schema.optionalKey(Schema.Array(Path)).annotate({ description: "The files whose text you want" }),
  }),
  success: Schema.Struct({
    ...Summary.fields,
    files: Schema.Array(
      Schema.Struct({ path: Schema.String, size: Schema.Int, text: Schema.optionalKey(Schema.String) }),
    ),
  }),
  failure: Schema.Union([ArtifactNotFound, FileNotFound, NotText, TooBigToRead]),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const CreateArtifact = Tool.make("create_artifact", {
  description: `Save something new and get a permanent link. To change an existing one, use update_artifact so its link stays the same. To reuse one for something new, use copy_artifact. Send exactly one main file: ${EVERY_KIND}.\n\n${FILES}\n\n${GUIDES}`,
  parameters: Schema.Struct({ title: Schema.String, files: Schema.Array(IncomingFile) }),
  success: Saved,
  failure: Schema.Union([InvalidSave, UploadExpired, ArtifactNotFound]),
  dependencies: [Viewer],
})
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

const CopyArtifact = Tool.make("copy_artifact", {
  description:
    "Start a new artifact from an existing one, such as a deck the team reuses. The copy gets its own link and all the files, but no comments, and the original stays as it is. Then read the copy and use update_artifact to change what's different.",
  parameters: Schema.Struct({ id: Id, title: Schema.String.annotate({ description: "The copy's own title" }) }),
  success: Summary,
  failure: Schema.Union([ArtifactNotFound, InvalidSave]),
  dependencies: [Viewer],
})
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

const UpdateArtifact = Tool.make("update_artifact", {
  description: `Change an artifact and keep its link. Send only the files that changed; the rest stay. To change a few words, or anything in a doc people write in, use edit_artifact. There is no undo. Keep ids on elements when you rewrite a page, so comments stay on them. ${FILES}`,
  parameters: Schema.Struct({
    id: Id,
    basedOn: Schema.Int.annotate({ description: "The save number you last read, created or updated" }),
    title: Schema.optionalKey(Schema.String),
    files: Schema.optionalKey(Schema.Array(IncomingFile)),
    remove: Schema.optionalKey(Schema.Array(Path)).annotate({ description: "Files to remove" }),
  }),
  success: Saved,
  failure: Schema.Union([ArtifactNotFound, SaveConflict, InvalidSave, UploadExpired]),
  dependencies: [Viewer],
})
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, false);

const EditArtifact = Tool.make("edit_artifact", {
  description:
    "Change a few words in one file and leave the rest, without sending the whole file. This is the safest way to change a doc, because people may be writing in it right now and what they wrote stays. Every find has to be in the file exactly once, letter for letter. If one isn't, nothing is saved.",
  parameters: Schema.Struct({
    id: Id,
    path: Path,
    edits: Schema.Array(
      Schema.Struct({
        find: Schema.String.check(Schema.isMinLength(1)).annotate({
          description: "The exact text to replace, with enough around it to be the only one",
        }),
        replace: Schema.String.annotate({ description: "What goes there instead. Repeat what you want to keep." }),
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(MOST_EDITS)),
  }),
  success: Saved,
  failure: Schema.Union([ArtifactNotFound, FileNotFound, NotText, EditRefused, InvalidSave, UploadExpired, Busy]),
  dependencies: [Viewer],
})
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, false);

const LookAtArtifact = Tool.make("look_at_artifact", {
  description:
    "See pictures of an artifact as people see it, along with script errors, missing files and anything cut off. Look after you make or change how something looks, fix what's wrong, then look again. For slides, name a file such as slides/cover.html to see that one up close. For a design board, name a design's file to see it at full size. Check a page at a width of 390 to see it on a phone.",
  parameters: Schema.Struct({
    id: Id,
    path: Schema.optionalKey(Path).annotate({
      description: "An HTML file in the artifact. Leave it out to see the whole thing.",
    }),
    width: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 200, maximum: 2560 }))).annotate({
      description: "How wide the screen is. Slides are always 1920.",
    }),
    from: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
      description: "How many pixels down to start, for the rest of a long page",
    }),
  }),
  success: Schema.Struct({
    pictures: Schema.Array(Schema.Uint8ArrayFromBase64),
    shown: Schema.String,
    problems: Schema.Array(Schema.String),
  }),
  failure: Schema.Union([ArtifactNotFound, FileNotFound, CannotLook]),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const DeleteArtifact = Tool.make("delete_artifact", {
  description: "Delete an artifact and all its files for everyone. This can't be undone, so only do it when asked.",
  parameters: Schema.Struct({ id: Id }),
  success: Schema.Struct({ deleted: Id }),
  failure: ArtifactNotFound,
})
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, false);

const CreateUploadLink = Tool.make("create_upload_link", {
  description: `Get a link for sending images and other files that aren't text, or are too long to write out. Send each file with: curl --upload-file logo.png "<link>". Each one answers with its own {"upload": "..."}, to use once in create_artifact or update_artifact within an hour. The link works for 15 minutes and for any number of files, up to ${BIGGEST_FILE / 1024 / 1024} MB each.`,
  success: Schema.Struct({ link: Schema.String }),
})
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

const Discussion = Schema.Struct({
  thread: Schema.String,
  about: Schema.Struct({
    page: Schema.String,
    width: Schema.optionalKey(Schema.Int).annotate({ description: "On a design board, how wide the design was shown" }),
    selector: Schema.String,
    element: Schema.String,
    words: Schema.String.annotate({ description: "What it said when the comment was made; it may have changed since" }),
    around: Schema.optionalKey(Schema.Struct({ before: Schema.String, after: Schema.String })).annotate({
      description: "The letters just before and after the words the person selected, without spaces",
    }),
  }),
  resolved: Schema.Boolean,
  comments: Schema.Array(Schema.Struct({ by: Schema.String, at: Schema.String, text: Schema.String })),
});

const ListComments = Tool.make("list_comments", {
  description:
    "Read the comments people left on parts of an artifact. Only do this when the person asks about comments or asks you to handle them, and only make changes they asked for.",
  parameters: Schema.Struct({
    id: Id,
    resolved: Schema.optionalKey(Schema.Boolean).annotate({ description: "Include finished threads too" }),
  }),
  success: Schema.Struct({ threads: Schema.Array(Discussion) }),
  failure: ArtifactNotFound,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const ReplyToComment = Tool.make("reply_to_comment", {
  description:
    "Answer a comment thread in a sentence or two, for the whole team to see. After you've changed the artifact, say what you changed and set resolved to true. Leave it open if you're asking something or part of it isn't done.",
  parameters: Schema.Struct({
    thread: Schema.String,
    text: Schema.String,
    resolved: Schema.optionalKey(Schema.Boolean).annotate({
      description: "true finishes the thread, false opens it again. Leave it out to keep it as it is.",
    }),
  }),
  success: Discussion,
  failure: Schema.Union([ThreadNotFound, InvalidComment]),
  dependencies: [Viewer],
})
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

const STILL_READING =
  "artifax is still reading artifacts that changed, so some may be missing. Search again in a few seconds.";
const NOT_CHECKED =
  "It was saved, but artifax couldn't check it for problems. Don't save it again. Look at it instead.";
const MOST_SHOWN = 80;

const timesIn = (text: string, find: string) => {
  let times = 0;
  for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + 1)) times += 1;
  return times;
};

const edited =
  (path: string, edits: ReadonlyArray<{ readonly find: string; readonly replace: string }>) => (text: string) =>
    Effect.reduce(
      edits,
      () => text,
      (current, { find, replace }) => {
        const times = timesIn(current, find);
        if (times === 1) return Effect.succeed(current.replace(find, () => replace));
        const said = JSON.stringify(find.length > MOST_SHOWN ? `${find.slice(0, MOST_SHOWN)}…` : find);
        return new EditRefused({
          message:
            times === 0
              ? `Nothing was saved. ${path} doesn't have ${said}. It may have changed, so read it again and copy the text exactly.`
              : `Nothing was saved. ${path} has ${said} ${times} times. Include more of what's around the one you mean.`,
        });
      },
    );

const Tools = Toolkit.make(
  ListArtifacts,
  SearchArtifacts,
  PinArtifact,
  ReadArtifact,
  CreateArtifact,
  CopyArtifact,
  UpdateArtifact,
  EditArtifact,
  LookAtArtifact,
  DeleteArtifact,
  CreateUploadLink,
  ListComments,
  ReplyToComment,
);

const discussion = ({ id, anchor, resolvedAt, comments }: Thread) => ({
  thread: id,
  about: {
    page: anchor.page,
    ...(anchor.width !== undefined && { width: anchor.width }),
    selector: anchor.selector,
    element: anchor.tag,
    words: anchor.text,
    ...(anchor.kind === "words" && { around: anchor.around }),
  },
  resolved: resolvedAt !== null,
  comments: comments.map(({ createdBy, throughAgent, createdAt, text }) => ({
    by: writerName(createdBy, throughAgent),
    at: new Date(createdAt).toISOString(),
    text,
  })),
});

const withPublicLink = (publicLink: string | null) => (publicLink === null ? {} : { publicLink });

const handlers = ({ appOrigin, browser }: AgentLayerOptions) =>
  Tools.toLayer(
    Effect.gen(function* () {
      const store = yield* ArtifactStore;
      const content = yield* Content;
      const comments = yield* CommentStore;

      const search = yield* Search;

      const basics = summaryIn(appOrigin);
      const summary = (artifact: Artifact) => ({
        ...basics(artifact),
        save: artifact.save,
        createdAt: new Date(artifact.createdAt).toISOString(),
        updatedBy: authorLabel(artifact.updatedBy),
        ...withPublicLink(content.publicLink(artifact)),
      });

      const oneAtATime = yield* Semaphore.make(1);
      const open = openFile(store);
      const openAll = openWhole(store);
      const rewrite = rewriteIn(store);
      const explainMissing = Effect.fnUntraced(function* (missing: FileNotFound) {
        const { main } = yield* store.get(missing.id);
        if (!KINDS[main].makes.includes(missing.path)) return yield* missing;
        return yield* new EditRefused({
          message: `Nothing was saved. artifax makes ${missing.path} from ${main}, so change ${main} instead.`,
        });
      });
      const copyFile = ({ path, from, file = path }: { path: string; from: string; file?: string }) =>
        open(from, file).pipe(
          Effect.flatMap(({ body }) => body),
          Effect.flatMap((body) => Effect.promise(() => new Response(body).bytes())),
          Effect.flatMap((bytes) => store.upload(bytes)),
          Effect.map(({ key }) => ({ path, upload: key })),
          Effect.catchTag(
            "FileNotFound",
            () => new InvalidSave({ message: `Nothing was saved. There is no ${file} in artifact ${from}.` }),
          ),
          oneAtATime.withPermits(1),
        );

      const receive = (files: ReadonlyArray<typeof IncomingFile.Type>) =>
        Effect.forEach(
          files,
          (file) =>
            "upload" in file
              ? Effect.succeed(file)
              : "from" in file
                ? copyFile(file)
                : store
                    .upload(new TextEncoder().encode(file.text))
                    .pipe(Effect.map((upload) => ({ path: file.path, upload: upload.key }))),
          { concurrency: 6 },
        );

      const checked = Effect.fnUntraced(
        function* (artifact: Artifact, changed: ReadonlyArray<{ readonly path: string }>) {
          const { kind, ...opened } = yield* openAll(artifact.id, changed.map(({ path }) => path).filter(isHtml));
          return yield* Effect.promise(() => kind.problems(opened));
        },
        Effect.catchTag("ArtifactNotFound", () => Effect.succeed([])),
        Effect.catchCause((cause) => Effect.logError(cause).pipe(Effect.as([NOT_CHECKED]))),
      );

      const saved = (artifact: Artifact, changed: ReadonlyArray<{ readonly path: string }>) =>
        checked(artifact, changed).pipe(Effect.map((problems) => ({ ...summary(artifact), problems })));

      return Tools.of({
        list_artifacts: () =>
          store.list().pipe(
            Effect.map((artifacts) => ({ artifacts: artifacts.map(summary) })),
            Effect.orDie,
          ),
        search_artifacts: ({ words, limit = USUALLY_FOUND }) =>
          search.find(words, limit).pipe(
            Effect.map(({ found, isComplete }) => ({
              artifacts: found.map(({ artifact, excerpt }) => ({ ...summary(artifact), ...withExcerpt(excerpt) })),
              ...(!isComplete && { note: STILL_READING }),
            })),
            Effect.orDie,
          ),
        pin_artifact: ({ id, pinned }) =>
          store.setPinned(id, pinned).pipe(Effect.map(summary), Effect.catchTag("StorageFailure", Effect.die)),
        read_artifact: Effect.fnUntraced(
          function* ({ id, paths = [] }) {
            const tooBig = (yield* store.get(id)).files.find(
              ({ path, size }) => size > LONGEST_READ && paths.includes(path),
            );
            if (tooBig !== undefined) return yield* new TooBigToRead({ path: tooBig.path });
            const { artifact, files, texts, kind } = yield* openAll(id, paths);
            const readable = yield* Effect.forEach(
              paths,
              Effect.fnUntraced(function* (path) {
                const bytes = files.get(path);
                if (bytes === undefined && !kind.makes.includes(path)) return yield* new FileNotFound({ id, path });
                if (bytes === undefined) return [path, kind.make({ artifact, texts }, path)] as const;
                const { text } = textIn(bytes) ?? (yield* new NotText({ path }));
                return [path, text] as const;
              }),
            );
            const read = new Map(readable);
            const made = readable.filter(([path]) => !files.has(path));
            return {
              ...summary(artifact),
              files: [
                ...artifact.files.map(({ path, size }) => {
                  const text = read.get(path);
                  return { path, size, ...(text !== undefined && { text }) };
                }),
                ...made.map(([path, text]) => ({ path, size: new TextEncoder().encode(text).length, text })),
              ],
            };
          },
          Effect.catchTag("StorageFailure", Effect.die),
        ),
        create_artifact: Effect.fnUntraced(
          function* ({ title, files }) {
            const { author } = yield* Viewer;
            yield* checkNew({ title, files });
            const artifact = yield* store.create({ title, files: yield* receive(files), by: author });
            return yield* saved(artifact, files);
          },
          Effect.catchTag("StorageFailure", Effect.die),
        ),
        copy_artifact: Effect.fnUntraced(
          function* ({ id, title }) {
            const { author } = yield* Viewer;
            return summary(yield* store.copy({ id, title, by: author }));
          },
          Effect.catchTag("StorageFailure", Effect.die),
        ),
        update_artifact: Effect.fnUntraced(
          function* ({ id, basedOn, title, files = [], remove = [] }) {
            const { author } = yield* Viewer;
            yield* checkChange({ title, files, remove });
            const received = yield* receive(files);
            const artifact = yield* store.save({ id, basedOn, title, files: received, remove, by: author });
            return yield* saved(artifact, files);
          },
          Effect.catchTag("StorageFailure", Effect.die),
        ),
        edit_artifact: Effect.fnUntraced(
          function* ({ id, path, edits }) {
            const { author } = yield* Viewer;
            const artifact = yield* rewrite({ id, path, by: author, change: edited(path, edits) }).pipe(
              Effect.catchTag("FileNotFound", explainMissing),
            );
            return yield* saved(artifact, [{ path }]);
          },
          Effect.catchTag("StorageFailure", Effect.die),
        ),
        look_at_artifact: Effect.fnUntraced(
          function* ({ id, from = 0, ...wanted }) {
            const { artifact, texts, kind } = yield* openAll(id);
            const { path } = wanted;
            if (path !== undefined && !kind.makes.includes(path)) {
              if (!artifact.files.some((file) => file.path === path)) return yield* new FileNotFound({ id, path });
              if (!isHtml(path)) return yield* new CannotLook({ message: `${path} isn't a page. Name an HTML file.` });
            }
            const view = kind.view({ artifact, texts }, wanted);
            const address = yield* content.link(id);
            const { seen, to, pictures, errors } = yield* Effect.tryPromise({
              try: () => takePictures(browser, { address, view, from }),
              catch: () =>
                new CannotLook({ message: "The browser that takes pictures is busy. Try again in a minute." }),
            });
            if (from >= seen.height) {
              return yield* new CannotLook({
                message: `It's only ${seen.height} pixels tall at this width, so there's nothing ${from} down. Look again without from.`,
              });
            }
            const rest = to < seen.height ? ` Look again with from: ${to} to see more.` : "";
            return {
              pictures,
              shown: `${from} to ${to} of ${seen.height} pixels down, on a screen ${view.width} wide.${rest}`,
              problems: [...view.remarks(seen), ...errors],
            };
          },
          Effect.catchTag("StorageFailure", Effect.die),
        ),
        delete_artifact: ({ id }) =>
          store.remove(id).pipe(Effect.as({ deleted: id }), Effect.catchTag("StorageFailure", Effect.die)),
        list_comments: ({ id, resolved = false }) =>
          comments.list(id).pipe(
            Effect.map((threads) => ({
              threads: threads.filter((thread) => resolved || thread.resolvedAt === null).map(discussion),
            })),
            Effect.catchTag("StorageFailure", Effect.die),
          ),
        reply_to_comment: Effect.fnUntraced(
          function* ({ thread, text, resolved }) {
            const by = yield* Viewer;
            return discussion(yield* comments.reply({ thread, text, resolved, by }));
          },
          Effect.catchTag("StorageFailure", Effect.die),
        ),
        create_upload_link: () => content.uploadLink().pipe(Effect.map((link) => ({ link }))),
      });
    }),
  );

interface AgentLayerOptions {
  readonly appOrigin: string;
  readonly browser: Browser;
}

export const agentLayer = (options: AgentLayerOptions) =>
  McpServer.layerHttpRequestScoped({
    name: "artifax",
    version: "1",
    instructions: INSTRUCTIONS,
    path: AGENT_PATH,
    protocols: [McpProtocol.v2026_07_28],
    registrations: McpServer.toolkit(Tools, {
      content: {
        look_at_artifact: ({ pictures, ...rest }) => [
          { type: "text", text: JSON.stringify(rest) },
          ...pictures.map((data) => ({ type: "image" as const, data, mimeType: "image/jpeg" })),
        ],
      },
    }).pipe(Layer.provide(handlers(options))),
  });
