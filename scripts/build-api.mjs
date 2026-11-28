import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'api');
fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [path.join(rootDir, 'server/vercelEntry.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  packages: 'external',
  outfile: path.join(outDir, 'index.mjs'),
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

console.log('Built Vercel serverless function bundle: api/index.mjs');
