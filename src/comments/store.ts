import { Clock, Context, Effect, Layer, Schema } from "effect";
import { attempt } from "../artifacts/attempt.ts";
import { ArtifactNotFound, type StorageFailure } from "../artifacts/model.ts";
import { Anchor, type Comment, CommentText, InvalidComment, type Thread, ThreadNotFound } from "./model.ts";

interface Author {
  readonly author: string;
  readonly throughAgent: boolean;
}

interface StartInput {
  readonly artifactId: string;
  readonly anchor: Anchor;
  readonly text: string;
  readonly by: Author;
}

interface ReplyInput {
  readonly thread: string;
  readonly text: string;
  readonly resolved?: boolean | undefined;
  readonly by: Author;
}

interface ResolveInput {
  readonly thread: string;
  readonly resolved: boolean;
  readonly by: Author;
}

export class CommentStore extends Context.Service<
  CommentStore,
  {
    list(artifactId: string): Effect.Effect<ReadonlyArray<Thread>, ArtifactNotFound | StorageFailure>;
    start(input: StartInput): Effect.Effect<Thread, ArtifactNotFound | InvalidComment | StorageFailure>;
    reply(input: ReplyInput): Effect.Effect<Thread, ThreadNotFound | InvalidComment | StorageFailure>;
    resolve(input: ResolveInput): Effect.Effect<Thread, ThreadNotFound | StorageFailure>;
  }
>()("artifax/comments/CommentStore") {
  static readonly layer = (db: D1Database) => Layer.sync(CommentStore, () => make(db));
}

interface ThreadRow {
  readonly id: string;
  readonly artifactId: string;
  readonly anchor: string;
  readonly resolvedAt: number | null;
  readonly resolvedBy: string | null;
}

interface CommentRow extends Omit<Comment, "throughAgent"> {
  readonly threadId: string;
  readonly throughAgent: number;
}

const THREADS = `SELECT id, artifact_id AS artifactId, anchor, resolved_at AS resolvedAt, resolved_by AS resolvedBy
  FROM threads`;

const COMMENTS = `SELECT comments.id, comments.thread_id AS threadId, comments.text, comments.created_at AS createdAt,
  comments.created_by AS createdBy, comments.through_agent AS throughAgent FROM comments`;

const readAnchor = Schema.decodeSync(Schema.fromJsonString(Anchor));

const checkedText = (text: string) =>
  Schema.decodeEffect(CommentText)(text).pipe(Effect.mapError(() => new InvalidComment()));

const toThreads = (threads: ReadonlyArray<ThreadRow>, comments: ReadonlyArray<CommentRow>): Array<Thread> => {
  const byThread = Map.groupBy(comments, (comment) => comment.threadId);
  return threads
    .map((thread) => ({
      ...thread,
      anchor: readAnchor(thread.anchor),
      comments: (byThread.get(thread.id) ?? []).map((comment) => ({
        id: comment.id,
        text: comment.text,
        createdAt: comment.createdAt,
        createdBy: comment.createdBy,
        throughAgent: comment.throughAgent === 1,
      })),
    }))
    .toSorted((a, b) => (a.comments[0]?.id ?? 0) - (b.comments[0]?.id ?? 0));
};

const make = (db: D1Database): CommentStore["Service"] => {
  const readThread = (id: string) => [
    db.prepare(`${THREADS} WHERE id = ?`).bind(id),
    db.prepare(`${COMMENTS} WHERE comments.thread_id = ? ORDER BY comments.id`).bind(id),
  ];

  const threadIn = (results: ReadonlyArray<D1Result>) => {
    const [threads, comments] = results.slice(-2);
    return toThreads((threads?.results ?? []) as Array<ThreadRow>, (comments?.results ?? []) as Array<CommentRow>)[0];
  };

  const list = Effect.fn("CommentStore.list")(function* (artifactId: string) {
    const [artifacts, threads, comments] = yield* attempt(() =>
      db.batch([
        db.prepare("SELECT id FROM artifacts WHERE id = ?").bind(artifactId),
        db.prepare(`${THREADS} WHERE artifact_id = ?`).bind(artifactId),
        db
          .prepare(
            `${COMMENTS} JOIN threads ON threads.id = comments.thread_id WHERE threads.artifact_id = ?
             ORDER BY comments.id`,
          )
          .bind(artifactId),
      ]),
    );
    if (artifacts?.results.length !== 1) return yield* new ArtifactNotFound({ id: artifactId });
    return toThreads(threads?.results as Array<ThreadRow>, comments?.results as Array<CommentRow>);
  });

  const start = Effect.fn("CommentStore.start")(function* ({ artifactId, anchor, text, by }: StartInput) {
    const words = yield* checkedText(text);
    const now = yield* Clock.currentTimeMillis;
    const id = crypto.randomUUID();
    const results = yield* attempt(() =>
      db.batch([
        db
          .prepare("INSERT INTO threads (id, artifact_id, anchor) SELECT ?, id, ? FROM artifacts WHERE id = ?")
          .bind(id, JSON.stringify(anchor), artifactId),
        addComment(id, words, now, by),
        ...readThread(id),
      ]),
    );
    return threadIn(results) ?? (yield* new ArtifactNotFound({ id: artifactId }));
  });

  const addComment = (thread: string, text: string, now: number, by: Author) =>
    db
      .prepare(
        `INSERT INTO comments (thread_id, text, created_at, created_by, through_agent)
         SELECT id, ?, ?, ?, ? FROM threads WHERE id = ?`,
      )
      .bind(text, now, by.author, by.throughAgent ? 1 : 0, thread);

  const setResolved = (thread: string, resolved: boolean, now: number, by: Author) =>
    db
      .prepare("UPDATE threads SET resolved_at = ?, resolved_by = ? WHERE id = ?")
      .bind(resolved ? now : null, resolved ? by.author : null, thread);

  const reply = Effect.fn("CommentStore.reply")(function* ({ thread, text, resolved, by }: ReplyInput) {
    const words = yield* checkedText(text);
    const now = yield* Clock.currentTimeMillis;
    const results = yield* attempt(() =>
      db.batch([
        addComment(thread, words, now, by),
        ...(resolved === undefined ? [] : [setResolved(thread, resolved, now, by)]),
        ...readThread(thread),
      ]),
    );
    return threadIn(results) ?? (yield* new ThreadNotFound({ id: thread }));
  });

  const resolve = Effect.fn("CommentStore.resolve")(function* ({ thread, resolved, by }: ResolveInput) {
    const now = yield* Clock.currentTimeMillis;
    const results = yield* attempt(() => db.batch([setResolved(thread, resolved, now, by), ...readThread(thread)]));
    return threadIn(results) ?? (yield* new ThreadNotFound({ id: thread }));
  });

  return CommentStore.of({ list, start, reply, resolve });
};
