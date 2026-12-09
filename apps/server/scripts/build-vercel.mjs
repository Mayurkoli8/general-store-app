/**
 * Builds a self-contained Vercel deployment in deploy/vercel:
 *   api/index.mjs  – the whole API (Fastify + shared packages) bundled into one file
 *   vercel.json    – every path goes to that function; region next to the database
 * Deploy with: npm run deploy:vercel -w @mm/server
 */
import { build } from 'esbuild';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../../deploy/vercel');
mkdirSync(resolve(out, 'api'), { recursive: true });

await build({
  entryPoints: [resolve(here, '../src/vercel.ts')],
  outfile: resolve(out, 'api/index.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  sourcemap: 'linked',
  // PGlite is only for local development; pg-native is an optional pg add-on we don't use.
  external: ['@electric-sql/pglite', 'pg-native'],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
});

// ── App releases for in-app updates: newest dist/BSL-Store-<version>.apk → public/app/ + latest.json ──
const repo = resolve(here, '../../..');
const appJson = JSON.parse(readFileSync(resolve(repo, 'apps/mobile/app.json'), 'utf8')).expo;
const apkName = `BSL-Store-${appJson.version}.apk`;
const apkSrc = resolve(repo, 'dist', apkName);
const pub = resolve(out, 'public');
rmSync(resolve(pub, 'app'), { recursive: true, force: true });
mkdirSync(resolve(pub, 'app'), { recursive: true });
writeFileSync(resolve(pub, 'index.html'), '<!doctype html><meta http-equiv="refresh" content="0;url=/admin">');
if (existsSync(apkSrc)) {
  copyFileSync(apkSrc, resolve(pub, 'app', apkName));
  const notesFile = resolve(repo, 'apps/mobile/release-notes.txt');
  const info = {
    versionName: appJson.version,
    versionCode: appJson.android.versionCode,
    url: `/app/${apkName}`,
    sizeBytes: statSync(apkSrc).size,
    sha256: createHash('sha256').update(readFileSync(apkSrc)).digest('hex'),
    notes: existsSync(notesFile) ? readFileSync(notesFile, 'utf8').trim() : '',
    publishedAt: new Date().toISOString(),
  };
  writeFileSync(resolve(pub, 'app', 'latest.json'), `${JSON.stringify(info, null, 2)}\n`);
  console.log(`Publishing app ${info.versionName} (code ${info.versionCode}, ${(info.sizeBytes / 1e6).toFixed(1)} MB)`);
} else {
  console.warn(`No ${apkName} in dist/: build it first (scripts/build-android-apk.ps1). Publishing without an app release.`);
}


// ── Web app for iPhone users (built by apps/mobile/scripts/build-web.mjs) ──
const webSrc = resolve(repo, 'dist/web');
rmSync(resolve(pub, 'web'), { recursive: true, force: true });
if (existsSync(resolve(webSrc, 'index.html'))) {
  cpSync(webSrc, resolve(pub, 'web'), { recursive: true });
  console.log('Publishing web app at /web');
} else {
  console.warn('No dist/web: run `node apps/mobile/scripts/build-web.mjs` to include the iPhone web app.');
}

writeFileSync(
  resolve(out, 'vercel.json'),
  JSON.stringify(
    {
      $schema: 'https://openapi.vercel.sh/vercel.json',
      regions: ['sin1'],
      outputDirectory: 'public',
      functions: { 'api/index.mjs': { maxDuration: 60 } },
      rewrites: [
        // Web app routes (/web/home, /web/stock…) are handled by the app itself.
        { source: '/web', destination: '/web/index.html' },
        { source: '/web/:path*', destination: '/web/index.html' },
        { source: '/(.*)', destination: '/api' },
      ],
      headers: [
        { source: '/(.*)', headers: [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] },
        { source: '/app/latest.json', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
        // On-device SQLite (WebAssembly) needs a cross-origin isolated page. require-corp works on iPhone Safari.
        {
          source: '/web(.*)',
          headers: [
            { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
            { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
            { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          ],
        },
        { source: '/web/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
        { source: '/web/index.html', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
        { source: '/app/(.*).apk', headers: [{ key: 'Content-Type', value: 'application/vnd.android.package-archive' }] },
      ],
    },
    null,
    2,
  ) + '\n',
);
writeFileSync(resolve(out, 'package.json'), JSON.stringify({ name: 'mauli-masale-api', private: true, type: 'module', engines: { node: '24.x' } }, null, 2) + '\n');
writeFileSync(resolve(out, '.gitignore'), '.vercel\n');
console.log(`Built ${out}`);
