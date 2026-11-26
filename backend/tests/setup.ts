import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
      TEST_SEED: string[];
    }
  }
}

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
// Several suites assert against specific seeded reports, so every file
// starts from the full seed rather than from empty tables.
await env.DB.batch(env.TEST_SEED.map((sql) => env.DB.prepare(sql)));
