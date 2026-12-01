// Settings: coach options, backup export and import, and the licences the app ships under.

import type { Page } from '../router.js';
import { exportBackup, importBackup, loadSettings, saveSettings } from '../storage/database.js';
import { validateBackup } from '../storage/storage-schema.js';
import { h } from '../ui/dom.js';

const SOURCE_URL = 'https://github.com/chinhnt113/xiangqi-coach';

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const settingsPage: Page = {
  route: 'settings',
  title: 'Cài đặt',
  async render(root) {
    const settings = await loadSettings();
    const message = h('p', { class: 'muted', 'aria-live': 'polite' });
    const say = (text: string, isError = false): void => {
      message.textContent = text;
      message.className = isError ? 'error' : 'muted';
    };

    const threats = h('input', { type: 'checkbox', checked: settings.threatWarnings });
    threats.addEventListener('change', () => {
      saveSettings({ ...settings, threatWarnings: threats.checked }).then(
        () => say('Đã lưu.'),
        (error: unknown) => say(`Không lưu được: ${String(error)}`, true),
      );
    });

    const exportButton = h('button', { class: 'button', type: 'button' }, 'Xuất dữ liệu (tệp JSON)');
    exportButton.addEventListener('click', () => {
      exportBackup().then(
        (backup) => {
          download(`xiangqi-coach-${backup.exportedAt.slice(0, 10)}.json`, JSON.stringify(backup, null, 1));
          say(`Đã xuất ${backup.games.length} ván.`);
        },
        (error: unknown) => say(`Không xuất được: ${String(error)}`, true),
      );
    });

    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'file-input', id: 'import-file' });
    file.addEventListener('change', () => {
      const picked = file.files?.[0];
      file.value = '';
      if (!picked) return;
      picked
        .text()
        .then((text) => {
          const backup = validateBackup(text);
          if (!confirm(`Nhập ${backup.games.length} ván và điểm ${Math.round(backup.rating.rating)} từ tệp? Dữ liệu hiện có trên máy sẽ bị thay thế.`)) return;
          return importBackup(backup).then(() => {
            threats.checked = backup.settings.threatWarnings;
            say(`Đã nhập ${backup.games.length} ván.`);
          });
        })
        .catch((error: unknown) => say(error instanceof Error ? error.message : String(error), true));
    });

    root.append(
      h('section', { class: 'card' }, h('h1', {}, 'Cài đặt'), h('label', { class: 'check' }, threats, h('span', {}, 'Chế độ Học: hỏi khi đối phương đang dọa ăn quân'))),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Dữ liệu'),
        h('p', { class: 'muted small' }, 'Điểm, ván cờ, bài tập, bài học và cài đặt chỉ lưu trên máy này. Hãy xuất ra tệp để sao lưu hoặc chuyển sang máy khác.'),
        h('div', { class: 'actions' }, exportButton, h('label', { class: 'button', for: 'import-file' }, 'Nhập từ tệp'), file),
        message,
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Giới thiệu'),
        h('p', { class: 'small' }, 'Ứng dụng miễn phí, mã nguồn mở theo giấy phép GNU GPL phiên bản 3 trở lên. ', h('a', { href: SOURCE_URL, target: '_blank', rel: 'noopener' }, 'Mã nguồn'), '.'),
        h(
          'p',
          { class: 'small' },
          'Máy cờ: ',
          h('a', { href: 'https://github.com/official-pikafish/Pikafish', target: '_blank', rel: 'noopener' }, 'Pikafish'),
          ' (GPLv3, ',
          h('a', { href: 'engine/COPYING.txt', target: '_blank' }, 'giấy phép'),
          '). Bộ não (NNUE): ',
          h('a', { href: 'https://github.com/official-pikafish/Networks', target: '_blank', rel: 'noopener' }, 'official-pikafish/Networks'),
          ', chỉ dùng phi thương mại; dữ liệu huấn luyện từ dự án Pika Xiangqi Zero (ODbL). Luật cờ: ',
          h('a', { href: 'https://github.com/fairy-stockfish/Fairy-Stockfish', target: '_blank', rel: 'noopener' }, 'Fairy-Stockfish'),
          ' (GPLv3). Bản WASM dựa trên brianhliou/pikafish-wasm (GPLv3).',
        ),
      ),
    );
  },
};
