import type { D1Migration } from "@cloudflare/vitest-plugin";
import type { ResearchDatabase } from "../src/research/database.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      BEFORE_SEARCH: D1Database;
      FILES: R2Bucket;
      RESEARCH: DurableObjectNamespace<ResearchDatabase>;
      MIGRATIONS: D1Migration[];
    }
  }
}
