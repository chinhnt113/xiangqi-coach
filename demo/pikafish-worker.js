/* Pikafish browser UCI worker, driven by src/engine/wasm-transport.ts.
 * Adapted from the WASM spike, which adapted brianhliou/pikafish-wasm (GPLv3).
 * Classic worker (uses importScripts). The Emscripten module loads its
 * pthread workers from jsUrl through mainScriptUrlOrBlob, so this file can
 * live anywhere. All URLs in the init message must be absolute.
 *
 * init: { type: 'init', jsUrl, wasmUrl, netUrls, netBytes }
 *   Fetches the NNUE net first, as parts concatenated in order (static hosts
 *   such as Cloudflare Pages cap file size at 25 MiB). Progress messages carry
 *   loaded/total bytes. Writes the net into the module's in-memory filesystem
 *   as /pikafish.nnue, then builds the engine, whose default EvalFile
 *   resolves to that path.
 * command: { type: 'command', command } — one UCI line. */

let command = null;

async function fetchNet(urls, total) {
  const chunks = [];
  let loaded = 0;
  for (const url of urls) {
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`net fetch failed: ${url} ${response.status}`);
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      self.postMessage({ type: 'net-progress', loaded, total });
    }
  }
  if (total && loaded !== total) throw new Error(`net size mismatch: got ${loaded}, expected ${total}`);
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

self.addEventListener('message', async (event) => {
  const message = event.data;
  if (message?.type === 'init') {
    try {
      const netPromise = fetchNet(message.netUrls, message.netBytes);
      importScripts(message.jsUrl);
      const factory = self.Pikafish;
      if (typeof factory !== 'function') {
        throw new Error('Pikafish factory missing after script load');
      }
      const module = await factory({
        locateFile: (file) => (file.endsWith('.wasm') ? message.wasmUrl : file),
        mainScriptUrlOrBlob: message.jsUrl,
        print: (line) => self.postMessage({ type: 'line', line: String(line) }),
        printErr: (line) => self.postMessage({ type: 'stderr', line: String(line) }),
      });
      const net = await netPromise;
      module.FS.writeFile('/pikafish.nnue', net);
      self.postMessage({ type: 'net-written', bytes: net.byteLength });
      const initialize = module.cwrap('pikafish_initialize', null, []);
      command = module.cwrap('pikafish_command', null, ['string']);
      initialize();
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({
        type: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }

  if (message?.type === 'command' && typeof message.command === 'string') {
    if (!command) {
      self.postMessage({ type: 'error', error: 'Pikafish worker is not ready' });
      return;
    }
    command(message.command);
  }
});
