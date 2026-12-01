// Builds the app into dist/ for static hosting (GitHub Pages under /xiangqi-coach/, or any path: every URL is relative).
// Usage: node scripts/build-app.mjs   (npm run build:app)
// Env: PIKAFISH_WASM_DIR is the directory with pikafish.js, pikafish.wasm, net-manifest.json and the net parts (default demo/engine). ffish.wasm comes from that directory when present, else from node_modules/ffish-es6.
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const engineSrc = resolve(root, process.env.PIKAFISH_WASM_DIR ?? 'demo/engine');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readManifest() {
  const path = join(engineSrc, 'net-manifest.json');
  if (!existsSync(path)) fail(`No Pikafish WASM build in '${engineSrc}'. Set PIKAFISH_WASM_DIR to a directory with pikafish.js, pikafish.wasm, net-manifest.json and the net parts.`);
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(manifest.parts) || manifest.parts.length === 0 || !manifest.parts.every((part) => /^[\w.-]+$/.test(part))) {
    fail(`${path} must list the net parts as {"parts": [...], "bytes": n}`);
  }
  return manifest;
}

const manifest = readManifest();
rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'engine'), { recursive: true });

// Engine: Pikafish build, net parts, rules WASM, licence text.
const engineFiles = ['pikafish.js', 'pikafish.wasm', 'net-manifest.json', ...manifest.parts];
for (const file of engineFiles) {
  const from = join(engineSrc, file);
  if (!existsSync(from)) fail(`Missing ${from}`);
  copyFileSync(from, join(dist, 'engine', file));
}
const ffishWasm = [join(engineSrc, 'ffish.wasm'), join(root, 'node_modules/ffish-es6/ffish.wasm')].find(existsSync);
if (!ffishWasm) fail('Missing ffish.wasm: run npm ci');
copyFileSync(ffishWasm, join(dist, 'engine/ffish.wasm'));
engineFiles.push('ffish.wasm');
if (existsSync(join(engineSrc, 'COPYING.txt'))) {
  copyFileSync(join(engineSrc, 'COPYING.txt'), join(dist, 'engine/COPYING.txt'));
  engineFiles.push('COPYING.txt');
}

// App bundle and static shell.
await build({
  entryPoints: [join(root, 'app/main.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  outfile: join(dist, 'app.js'),
  logLevel: 'warning',
});
for (const file of ['index.html', 'styles.css', 'manifest.webmanifest']) copyFileSync(join(root, 'app', file), join(dist, file));
cpSync(join(root, 'app/icons'), join(dist, 'icons'), { recursive: true });
copyFileSync(join(root, 'demo/pikafish-worker.js'), join(dist, 'pikafish-worker.js'));
// Puzzle and lesson data, fetched by app/content/content-data.ts and precached with the shell for offline use. The puzzle sources file carries the licenses and notices of the imported collections (the MIT notice of XiangqiBench must ship with the data); it is served as .txt so a browser shows it instead of downloading it, and Settings links to it.
const dataFiles = { 'data/puzzles.json': 'data/puzzles/puzzles.json', 'data/lessons.json': 'data/lessons/lessons.json', 'data/puzzle-sources.txt': 'data/puzzles/SOURCES.md' };
mkdirSync(join(dist, 'data'));
for (const [to, from] of Object.entries(dataFiles)) copyFileSync(join(root, from), join(dist, to));
// The app's own license (GPLv3 or later), linked from Settings.
copyFileSync(join(root, 'LICENSE'), join(dist, 'LICENSE.txt'));

const shellFiles = ['index.html', 'app.js', 'styles.css', 'manifest.webmanifest', 'pikafish-worker.js', 'LICENSE.txt', ...Object.keys(dataFiles), ...readdirSync(join(dist, 'icons')).map((icon) => `icons/${icon}`)];
// Versions change whenever a cached file changes, so a new deploy installs a new service worker that refreshes the caches.
const digest = (files) => {
  const hash = createHash('sha256');
  for (const file of files) hash.update(file).update(readFileSync(join(dist, file)));
  return hash.digest('hex').slice(0, 12);
};
const sw = readFileSync(join(root, 'app/sw.js'), 'utf8')
  .replace('__SHELL_VERSION__', digest(shellFiles))
  .replace('__ENGINE_VERSION__', digest(engineFiles.map((file) => `engine/${file}`)))
  .replace('[] /* SHELL_FILES */', JSON.stringify(shellFiles))
  .replace('[] /* ENGINE_FILES */', JSON.stringify(engineFiles.map((file) => `engine/${file}`)));
writeFileSync(join(dist, 'sw.js'), sw);

const size = (dir) => readdirSync(dir).reduce((sum, name) => {
  const path = join(dir, name);
  return sum + (statSync(path).isDirectory() ? size(path) : statSync(path).size);
}, 0);
console.log(`dist/ ready: ${(size(dist) / 1e6).toFixed(1)} MB, app.js ${(statSync(join(dist, 'app.js')).size / 1e3).toFixed(0)} kB, ${manifest.parts.length} net parts`);
