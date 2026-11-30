// UCI transport over a native Pikafish child process (Node only). Used for build-time analysis and tests: twice as fast as WASM and deterministic with one thread.

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { UciTransport } from './uci-transport.js';

export type NativeTransportOptions = {
  /** Pikafish binary. Defaults to the PIKAFISH_BIN environment variable. */
  bin?: string;
  /** NNUE net passed as EvalFile. Defaults to PIKAFISH_NNUE; when both are unset the engine looks for pikafish.nnue itself. */
  nnue?: string;
};

export function createNativeTransport(options: NativeTransportOptions = {}): UciTransport {
  const bin = options.bin ?? process.env.PIKAFISH_BIN;
  const nnue = options.nnue ?? process.env.PIKAFISH_NNUE;
  if (!bin) throw new Error('Pikafish binary not set: pass options.bin or set PIKAFISH_BIN');
  if (nnue !== undefined && /[\r\n]/.test(nnue)) throw new Error('PIKAFISH_NNUE must be a single-line path');

  const child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lineListeners: Array<(line: string) => void> = [];
  const errorListeners: Array<(error: Error) => void> = [];
  const stderrTail: string[] = [];
  let closing = false;

  const fail = (error: Error): void => {
    if (closing) return;
    closing = true;
    for (const cb of errorListeners) cb(error);
  };

  createInterface({ input: child.stdout }).on('line', (line) => {
    for (const cb of lineListeners) cb(line);
  });
  // Keep the last stderr lines so an unexpected exit can say why.
  createInterface({ input: child.stderr }).on('line', (line) => {
    stderrTail.push(line);
    if (stderrTail.length > 5) stderrTail.shift();
  });
  child.on('error', (error) => fail(new Error(`Pikafish failed to start (${bin}): ${error.message}`)));
  child.on('exit', (code, signal) => {
    const detail = stderrTail.length > 0 ? `: ${stderrTail.join(' | ')}` : '';
    fail(new Error(`Pikafish exited (code ${code}, signal ${signal})${detail}`));
  });
  // Writes after the process died raise EPIPE here; the exit handler reports it.
  child.stdin.on('error', () => {});

  const send = (line: string): void => {
    if (!closing && child.stdin.writable) child.stdin.write(`${line}\n`);
  };
  // stdin is ordered, so this is applied before any command the client sends.
  if (nnue) send(`setoption name EvalFile value ${nnue}`);

  return {
    send,
    onLine: (cb) => void lineListeners.push(cb),
    onError: (cb) => void errorListeners.push(cb),
    close: () => {
      if (closing) return;
      send('quit');
      closing = true;
      child.stdin.end();
      // ponytail: fixed 2 s grace before SIGKILL; quit normally ends Pikafish within milliseconds.
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      }, 2000).unref();
    },
  };
}
