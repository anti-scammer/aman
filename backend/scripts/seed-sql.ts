/**
 * Writes the seed as SQL to the path given, for `wrangler d1 execute --file`.
 * See the db:seed scripts in package.json.
 */
import { writeFileSync } from 'node:fs';
import { seedStatements } from '../seed/sql.ts';

const out = process.argv[2];
if (!out) {
  console.error('usage: tsx scripts/seed-sql.ts <output.sql>');
  process.exit(1);
}
const statements = seedStatements();
writeFileSync(out, statements.join('\n') + '\n');
console.log(`Wrote ${statements.length} statements to ${out}`);
