// Starts headless Chrome and drives one page over the DevTools protocol. Shared by scripts/check-app-headless.mjs and app/tools/render-icons.mjs.
// Env: CHROME_BIN overrides the Chrome path.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Launches Chrome; returns { call, evaluate, on, close }. Always await close(), also on failure. */
export async function launchChrome() {
  const chromeBin = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const profileDir = mkdtempSync(join(tmpdir(), 'xiangqi-app-chrome-'));
  // Port 0 lets Chrome pick a free debugging port; it writes the port to DevToolsActivePort.
  const chrome = spawn(chromeBin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  const startError = new Promise((_, reject) => chrome.once('error', (error) => reject(new Error(`Cannot start Chrome at ${chromeBin}: ${error.message}`))));
  const close = async (ws) => {
    ws?.close();
    chrome.kill();
    await Promise.race([exited, sleep(3000)]);
    rmSync(profileDir, { recursive: true, force: true });
  };

  let ws;
  try {
    const socketUrl = await Promise.race([startError, pageSocket(profileDir)]);
    ws = new WebSocket(socketUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('DevTools WebSocket failed')), { once: true });
    });
  } catch (error) {
    await close(ws);
    throw error;
  }

  let nextId = 0;
  const pending = new Map();
  const handlers = new Map();
  ws.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id !== undefined) {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    } else if (message.method) {
      for (const handler of handlers.get(message.method) ?? []) handler(message.params);
    }
  });
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++nextId, (message) => (message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)));
      ws.send(JSON.stringify({ id: nextId, method, params }));
    });
  /** Evaluates an expression in the page, awaiting promises; throws on a page exception. */
  const evaluate = async (expression) => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(`page error: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
    return result.result?.value;
  };
  const on = (method, handler) => handlers.set(method, [...(handlers.get(method) ?? []), handler]);
  return { call, evaluate, on, close: () => close(ws) };
}

async function pageSocket(profileDir) {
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
