// Build da Vercel no formato Build Output API v3: um projeto só, com o front
// estático e uma função Node que atende /api/* e /p/:code.
//
//   .vercel/output/
//     config.json                 rotas
//     static/                     apps/web/dist
//     functions/api.func/         API empacotada + sharp + index.html
//
// Rodar localmente: node scripts/vercel-build.mjs (sem banco, pula as migrations).
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}.vercel/output`;
// Não pode se chamar "index": a Vercel serve uma função index.func na raiz (/), por cima do index.html.
const fn = `${out}/functions/api.func`;
const webDist = `${root}apps/web/dist`;

/** São Paulo. O banco da Neon fica na mesma região (aws-sa-east-1). */
const REGION = process.env.VERCEL_FUNCTION_REGION || 'gru1';
/** A função roda na mesma versão do Node que a Vercel usou no build (Settings → Node.js Version). */
const NODE_MAJOR = process.versions.node.split('.')[0];

const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const step = (name) => console.log(`\n▸ ${name}`);

// 1. Migrations: só no deploy de produção, para um preview não mexer no banco real.
const hasDb = Boolean(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL);
if (process.env.VERCEL_ENV === 'production') {
  if (!hasDb) throw new Error('Deploy de produção sem DATABASE_URL: ligue o banco da Neon ao projeto na Vercel.');
  step('migrations');
  run('node', ['packages/db/scripts/migrate.mjs']);
} else {
  console.log(`(migrations puladas: VERCEL_ENV=${process.env.VERCEL_ENV ?? 'local'})`);
}

// 2. Front
step('front');
run('pnpm', ['--filter', '@12for12/web', 'build']);

await rm(out, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await cp(webDist, `${out}/static`, { recursive: true });

// 3. API num arquivo só. O sharp fica de fora: tem binário nativo, entra via npm abaixo.
step('api');
await build({
  entryPoints: [`${root}apps/api/src/vercel.ts`],
  outfile: `${fn}/index.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: `node${NODE_MAJOR}`,
  external: ['sharp'],
  sourcemap: 'linked',
  legalComments: 'none',
  logLevel: 'warning',
  // Pacotes CommonJS dentro de um bundle ESM ainda chamam require/__dirname.
  banner: {
    js: [
      "import { createRequire as __cr } from 'node:module';",
      "import { fileURLToPath as __fu } from 'node:url';",
      "import { dirname as __dn } from 'node:path';",
      'const require = __cr(import.meta.url);',
      'const __filename = __fu(import.meta.url);',
      'const __dirname = __dn(__filename);',
    ].join('\n'),
  },
});
await cp(`${webDist}/index.html`, `${fn}/index.html`);

// 4. sharp com os binários de Linux (a máquina de build da Vercel e a função são Linux x64).
step('sharp');
// Mesma versão que o pnpm instalou para a API (o pacote não exporta package.json, então lemos o arquivo).
const sharpVersion = JSON.parse(await readFile(`${root}apps/api/node_modules/sharp/package.json`, 'utf8')).version;
await writeFile(
  `${fn}/package.json`,
  JSON.stringify({ private: true, type: 'module', dependencies: { sharp: sharpVersion } }, null, 2),
);
run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock', '--loglevel=error'], fn);

await writeFile(
  `${fn}/.vc-config.json`,
  JSON.stringify(
    {
      runtime: `nodejs${NODE_MAJOR}.x`,
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      memory: 1024,
      maxDuration: 30,
      regions: [REGION],
    },
    null,
    2,
  ),
);

// 5. Rotas: API e prévia de link na função; arquivos do front; o resto cai no index.html (SPA).
await writeFile(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
        { src: '^/api(?:/.*)?$', dest: '/api' },
        { src: '^/p/[^/]+/?$', dest: '/api' },
        { handle: 'filesystem' },
        { src: '^/assets/.*$', status: 404 },
        { src: '^/.*$', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);

step('pronto: .vercel/output');
