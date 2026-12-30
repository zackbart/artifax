import type { D1Migration } from "@cloudflare/vitest-plugin";

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      BEFORE_SEARCH: D1Database;
      FILES: R2Bucket;
      MIGRATIONS: D1Migration[];
    }
  }
}
