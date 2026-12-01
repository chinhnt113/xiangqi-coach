// The engine start deadline counts from the end of the net download.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withStartTimeout } from '../../app/engine/start-timeout.js';

const deferred = <T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void } => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('withStartTimeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does not time out while the net is still downloading', async () => {
    const work = deferred<string>();
    const net = deferred<void>();
    const result = withStartTimeout(work.promise, net.promise, 1000, 'slow');
    await vi.advanceTimersByTimeAsync(5000);
    work.resolve('ready');
    await expect(result).resolves.toBe('ready');
  });

  it('rejects with the message when the engine is not ready in time after the download', async () => {
    const work = deferred<string>();
    const net = deferred<void>();
    const result = withStartTimeout(work.promise, net.promise, 1000, 'slow');
    const caught = result.catch((error: unknown) => error);
    net.resolve();
    await vi.advanceTimersByTimeAsync(999);
    work.resolve('late');
    await expect(caught).resolves.toBe('late');

    const stuck = deferred<string>();
    const net2 = deferred<void>();
    const result2 = withStartTimeout(stuck.promise, net2.promise, 1000, 'slow').catch((error: unknown) => (error as Error).message);
    net2.resolve();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result2).resolves.toBe('slow');
  });

  it('passes a start error through', async () => {
    const work = deferred<string>();
    const result = withStartTimeout(work.promise, new Promise<void>(() => undefined), 1000, 'slow').catch((error: unknown) => (error as Error).message);
    work.reject(new Error('no SharedArrayBuffer'));
    await expect(result).resolves.toBe('no SharedArrayBuffer');
  });
});
