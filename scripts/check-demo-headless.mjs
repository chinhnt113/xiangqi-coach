// Opens the fact sheet demo page in headless Chrome over the DevTools protocol and prints its FactSheet.
// Usage: node scripts/check-demo-headless.mjs [url]   (default http://localhost:8771/; start demo/serve.py first)
// Exits non-zero when the page is not cross-origin isolated, reports window.demoError, times out, or the FactSheet has no engine lines or no facts.
// Env: CHROME_BIN overrides the Chrome path; DEMO_TIMEOUT_MS overrides the 120 s budget.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://localhost:8771/';
const chromeBin = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const timeoutMs = Number(process.env.DEMO_TIMEOUT_MS ?? 120_000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const profileDir = mkdtempSync(join(tmpdir(), 'xiangqi-demo-chrome-'));
// Port 0 lets Chrome pick a free debugging port; it writes the port to DevToolsActivePort.
const chrome = spawn(chromeBin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
const chromeExited = new Promise((resolve) => chrome.once('exit', resolve));
chrome.once('error', (error) => {
  console.error(`Cannot start Chrome at ${chromeBin}: ${error.message}`);
  process.exitCode = 1;
});

async function devtoolsPageSocket() {
  for (let attempt = 0; attempt < 50; attempt++) {
    await sleep(200);
    try {
      const port = readFileSync(join(profileDir, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      const targets = await fetch(`http://127.0.0.1:${port}/json`).then((response) => response.json());
      const page = targets.find((target) => target.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome is still starting.
    }
  }
  throw new Error('Chrome DevTools endpoint did not come up');
}

async function run() {
  const ws = new WebSocket(await devtoolsPageSocket());
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('DevTools WebSocket failed')), { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  ws.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  });
  const call = (method, params = {}) =>
    new Promise((resolve) => {
      pending.set(++nextId, resolve);
      ws.send(JSON.stringify({ id: nextId, method, params }));
    });
  const evaluate = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value;

  await call('Page.navigate', { url });
  const deadline = Date.now() + timeoutMs;
  let state;
  // Polls across the optional service-worker reload until the page reports a result or an error.
  while (Date.now() < deadline) {
    await sleep(500);
    state = await evaluate('({ isolated: self.crossOriginIsolated, result: window.demoResult, error: window.demoError })');
    if (state?.result || state?.error) break;
  }
  ws.close();

  console.log(JSON.stringify(state ?? null, null, 2));
  if (!state?.isolated) throw new Error('page is not cross-origin isolated');
  if (state.error) throw new Error(`demo failed: ${state.error}`);
  if (!state.result) throw new Error(`no FactSheet within ${timeoutMs} ms`);
  if (!(state.result.engine?.lines?.length > 0)) throw new Error('FactSheet has no engine lines');
  if (!(state.result.facts?.length > 0)) throw new Error('FactSheet has no facts');
}

try {
  await run();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  chrome.kill();
  await Promise.race([chromeExited, sleep(3000)]);
  rmSync(profileDir, { recursive: true, force: true });
}
