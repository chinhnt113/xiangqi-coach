// Settings: coach options, backup export and import, and the licences the app ships under.

import type { Page } from '../router.js';
import { exportBackup, importBackup, loadSettings, saveSettings } from '../storage/database.js';
import { validateBackup } from '../storage/storage-schema.js';
import { h } from '../ui/dom.js';
import { errorText } from '../ui/error-text.js';

const SOURCE_URL = 'https://github.com/chinhnt113/xiangqi-coach';

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const link = (href: string, text: string): HTMLAnchorElement => h('a', { href, target: '_blank', rel: 'noopener' }, text);

/** Sources and licenses of everything the app ships: its own code, the engine and its net, the rules library and the puzzle collections. The full texts ship with the app (LICENSE.txt, engine/COPYING.txt, data/puzzle-sources.txt). */
function credits(): HTMLElement {
  return h(
    'section',
    { class: 'card', 'data-testid': 'credits' },
    h('h2', {}, 'Nguồn và giấy phép'),
    h('p', { class: 'small' }, 'Ứng dụng miễn phí, mã nguồn mở theo giấy phép GNU GPL phiên bản 3 trở lên (', link('LICENSE.txt', 'toàn văn'), '). ', link(SOURCE_URL, 'Mã nguồn'), '.'),
    h(
      'ul',
      { class: 'credits small' },
      h('li', {}, 'Máy cờ: ', link('https://github.com/official-pikafish/Pikafish', 'Pikafish'), ', GPLv3 (', link('engine/COPYING.txt', 'giấy phép'), '). Bản chạy trên trình duyệt dựa trên brianhliou/pikafish-wasm, GPLv3.'),
      h(
        'li',
        {},
        'Bộ não của máy (NNUE): ',
        link('https://github.com/official-pikafish/Networks', 'official-pikafish/Networks'),
        ', theo giấy phép riêng của nhóm Pikafish: chỉ dùng hợp pháp, không dùng thương mại khi chưa được phép. Dữ liệu huấn luyện từ dự án Pika Xiangqi Zero, giấy phép Open Database License (ODbL).',
      ),
      h('li', {}, 'Luật cờ: ', link('https://github.com/fairy-stockfish/Fairy-Stockfish', 'Fairy-Stockfish'), ' qua gói ffish, GPLv3.'),
      h(
        'li',
        {},
        'Bài tập lấy từ ',
        link('https://github.com/chuccp/chess-train', 'chuccp/chess-train'),
        ' (nội dung CC0 1.0, phần lớn là thế cờ cổ phổ thuộc phạm vi công cộng) và ',
        link('https://github.com/floatai/xiangqibench', 'XiangqiBench'),
        ' (giấy phép MIT, Copyright (c) 2026 FloatAI). Các bài còn lại do dự án tự soạn hoặc lấy từ ván máy tự chơi; mọi lời giải do máy cờ kiểm tra.',
      ),
    ),
    h('p', { class: 'small' }, 'Nguồn bài tập, giấy phép và toàn văn thông báo MIT: ', link('data/puzzle-sources.txt', 'xem tệp nguồn'), '.'),
  );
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
        (error: unknown) => say(errorText(error, 'Không lưu được cài đặt.'), true),
      );
    });

    const exportButton = h('button', { class: 'button', type: 'button' }, 'Xuất dữ liệu (tệp JSON)');
    exportButton.addEventListener('click', () => {
      exportBackup().then(
        (backup) => {
          download(`xiangqi-coach-${backup.exportedAt.slice(0, 10)}.json`, JSON.stringify(backup, null, 1));
          say(`Đã xuất ${backup.games.length} ván.`);
        },
        (error: unknown) => say(errorText(error, 'Không xuất được dữ liệu.'), true),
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
        .catch((error: unknown) => say(errorText(error, 'Không nhập được tệp này.'), true));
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
      credits(),
    );
  },
};
