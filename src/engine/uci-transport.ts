// The only contract between the UCI client and an engine process: plain UCI text lines in both directions. Native Pikafish (Node child process) and Pikafish WASM (browser worker) each implement it; a future mobile WebView transport would too.

export type UciTransport = {
  /** Sends one UCI command line, without a trailing newline. */
  send(line: string): void;
  /** Registers a listener for every line the engine prints to stdout. */
  onLine(cb: (line: string) => void): void;
  /** Registers a listener for fatal failures: the process exited, or the worker failed. */
  onError(cb: (error: Error) => void): void;
  /** Asks the engine to quit and releases the process or worker. */
  close(): void;
};
