// Errors at the UI boundary. Raw error messages are English, may name a position, and are written for developers, so the page shows a fixed Vietnamese sentence and the raw error goes to the console.

/** An error whose message is a Vietnamese sentence written for the player, safe to show as it is. */
export class PlayerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlayerError';
  }
}

/** The text to show for `error`: its message when it is a PlayerError, otherwise `fallback`. Logs the raw error. */
export function errorText(error: unknown, fallback: string): string {
  console.error(error);
  return error instanceof PlayerError ? error.message : fallback;
}
