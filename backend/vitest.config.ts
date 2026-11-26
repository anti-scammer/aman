import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import { seedStatements } from './seed/sql.ts';

// Tests run inside workerd with the bindings from wrangler.jsonc, against a
// local D1 that tests/setup.ts migrates and seeds before every test file.
export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        // Tests stub env.AI, so nothing needs a connection to Cloudflare.
        remoteBindings: false,
        miniflare: {
          // Never reach the real Workers AI from a test: the LLM layer is off
          // unless a test turns it on and stubs env.AI.
          bindings: {
            LLM_ENABLED: 'false',
            TEST_MIGRATIONS: migrations,
            TEST_SEED: seedStatements(),
          },
        },
      }),
    ],
    test: {
      setupFiles: ['./tests/setup.ts'],
    },
  };
});
