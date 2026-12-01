// Loading screen for pages that need the engine: shows the net download progress (about 50 MB on the first visit) and resolves once the engine is ready.

import { engineStatus, onEngineStatus, whenEngineReady, type Analysis, type EngineStatus } from '../engine/engine-service.js';
import { h } from './dom.js';

const STEP_TEXT = {
  rules: 'Đang nạp luật cờ…',
  net: 'Đang tải bộ não của máy (khoảng 50 MB, chỉ tải lần đầu)…',
  engine: 'Đang khởi động máy…',
} as const;

const mb = (bytes: number): string => (bytes / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** Shows the loading card in `root` until the engine is ready, then removes it. Rejects with an AbortError when the page is left first. */
export function requireEngine(root: HTMLElement, signal: AbortSignal): Promise<Analysis> {
  if (engineStatus().state === 'ready') return whenEngineReady();
  const text = h('p', { class: 'loading-text', 'aria-live': 'polite' });
  const bar = h('progress', { class: 'loading-bar', max: 1 });
  const retry = h('button', { class: 'button', hidden: true }, 'Thử lại');
  const card = h('section', { class: 'card loading-card' }, h('h2', {}, 'Đang chuẩn bị máy'), text, bar, retry);
  root.append(card);

  const show = (status: EngineStatus): void => {
    retry.hidden = status.state !== 'failed';
    if (status.state === 'failed') {
      text.textContent = status.message; // a fixed Vietnamese sentence (see engine-service.ts)
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    if (status.state === 'loading') {
      text.textContent = status.step === 'net' && status.total > 0 ? `${STEP_TEXT.net} ${mb(status.loaded)} / ${mb(status.total)} MB` : STEP_TEXT[status.step];
      if (status.step === 'net' && status.total > 0) bar.value = status.loaded / status.total;
      else bar.removeAttribute('value'); // indeterminate
    }
  };
  show(engineStatus());
  const stop = onEngineStatus(show);

  return new Promise<Analysis>((resolve, reject) => {
    const attempt = (): void => {
      whenEngineReady().then(
        (analysis) => {
          stop();
          card.remove();
          if (signal.aborted) reject(new DOMException('Page left', 'AbortError'));
          else resolve(analysis);
        },
        () => {
          // The status listener already shows the failure; wait for "Thử lại".
        },
      );
    };
    retry.addEventListener('click', attempt);
    signal.addEventListener('abort', () => {
      stop();
      reject(new DOMException('Page left', 'AbortError'));
    });
    attempt();
  });
}
