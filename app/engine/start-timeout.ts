// Deadline for the engine start. Some browsers (in-app browsers in particular) download the net fine but never start the threaded WASM engine, so the loading screen would wait forever; the deadline turns that into the failed state with a hint.

import { PlayerError } from '../ui/error-text.js';

/** How long the engine may take to start once the net is downloaded. A mid-range phone needs a few seconds. */
export const ENGINE_START_TIMEOUT_MS = 45_000;

export const ENGINE_START_TIMEOUT_MESSAGE =
  'Máy chưa khởi động xong sau 45 giây. Hãy tải lại trang, hoặc mở ứng dụng bằng Chrome, Safari hoặc Edge bản mới: một số trình duyệt nhúng trong ứng dụng khác chặn các luồng WASM mà máy cờ cần.';

/** Resolves or rejects like `work`, but rejects with a PlayerError carrying `message` when `work` is still pending `ms` after `clockStart` resolves. */
export function withStartTimeout<T>(work: Promise<T>, clockStart: Promise<void>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (): boolean => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      return true;
    };
    void clockStart.then(() => {
      if (!settled) timer = setTimeout(() => settle() && reject(new PlayerError(message)), ms);
    });
    work.then(
      (value) => settle() && resolve(value),
      (error: unknown) => settle() && reject(error),
    );
  });
}
