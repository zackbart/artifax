import { join } from "node:path";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Config, Effect, Layer } from "effect";

const ROOT = join(import.meta.dirname, "..");
const NAME = "artifax";
const CLEAN_UP_HOURLY = "23 * * * *";
const SHORTEST_LINK_KEY = 32;

const AppHost = Config.NonEmptyString("ARTIFAX_APP_HOST");
const ShareHost = Config.NonEmptyString("ARTIFAX_SHARE_HOST");

export const artifax = Effect.gen(function* () {
  const appHost = yield* AppHost;
  const shareHost = yield* ShareHost;
  if (appHost === shareHost) return yield* Effect.die(new Error("Give ARTIFAX_SHARE_HOST its own address"));
  const linkKey = yield* Config.String("CONTENT_LINK_KEY");
  if (linkKey.length < SHORTEST_LINK_KEY) {
    return yield* Effect.die(new Error(`Make CONTENT_LINK_KEY at least ${SHORTEST_LINK_KEY} characters`));
  }
  const hqAudience = yield* Config.String("HQ_ACCESS_AUD").pipe(Config.withDefault(""));

  const records = yield* Cloudflare.D1.Database("Records", {
    name: NAME,
    migrations: join(ROOT, "migrations"),
  }).pipe(Alchemy.RemovalPolicy.retain());
  const files = yield* Cloudflare.R2.Bucket("Files", { name: NAME }).pipe(Alchemy.RemovalPolicy.retain());

  yield* Cloudflare.Worker("Worker", {
    name: NAME,
    main: join(ROOT, "src/server/worker.ts"),
    compatibility: { date: "2026-12-01", flags: ["global_fetch_strictly_public"] },
    workersDev: false,
    domain: { name: appHost, aliases: [shareHost] },
    crons: [CLEAN_UP_HOURLY],
    assets: {
      directory: join(ROOT, "dist/web"),
      runWorkerFirst: true,
      notFoundHandling: "single-page-application",
    },
    observability: { enabled: true },
    env: {
      DB: records,
      FILES: files,
      RESEARCH: Cloudflare.DurableObject("RESEARCH", { className: "ResearchDatabase" }),
      BROWSER: Cloudflare.Workers.Browser(),
      APP_ORIGIN: `https://${appHost}`,
      CONTENT_ORIGIN: `https://${shareHost}`,
      CONTENT_LINK_KEY: Config.Redacted("CONTENT_LINK_KEY"),
      ACCESS_TEAM_DOMAIN: yield* Config.NonEmptyString("ACCESS_TEAM_DOMAIN"),
      ACCESS_AUD: yield* Config.NonEmptyString("ACCESS_AUD"),
      CONNECTA_ACCESS_AUD: yield* Config.NonEmptyString("CONNECTA_ACCESS_AUD"),
      ...(hqAudience !== "" && { HQ_ACCESS_AUD: hqAudience }),
    },
  }).pipe(Alchemy.RemovalPolicy.protect());

  return { app: `https://${appHost}`, share: `https://${shareHost}` };
});

const state = Layer.unwrap(
  Effect.gen(function* () {
    const accountId = yield* Config.NonEmptyString("CLOUDFLARE_ACCOUNT_ID");
    const workerName = yield* Config.NonEmptyString("ALCHEMY_STATE_WORKER");
    return Cloudflare.state({ accountId, workerName });
  }).pipe(Effect.orDie),
);

export default Alchemy.Stack("Artifax", { providers: Cloudflare.providers(), state }, artifax);
