// Renders app/icons/icon.svg to the PNG icons the web manifest lists (Android needs PNGs to install the app). Run after changing the SVG:
//   node app/tools/render-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from './chrome-cdp.mjs';

const iconsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
const svg = readFileSync(join(iconsDir, 'icon.svg'), 'utf8');
// Maskable icons keep their content inside the central 80% circle; the plain icon is shrunk onto a full-bleed wood square.
const targets = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
];

const chrome = await launchChrome();
try {
  for (const { file, size, maskable } of targets) {
    await chrome.call('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
    const inner = maskable ? `<div style="position:absolute;inset:0;background:#e2b979"></div><div style="position:absolute;inset:12%">${svg}</div>` : svg;
    const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block;width:100%;height:100%}</style><div style="position:relative;width:${size}px;height:${size}px">${inner}</div>`;
    await chrome.call('Page.navigate', { url: `data:text/html;base64,${Buffer.from(html).toString('base64')}` });
    await new Promise((resolve) => setTimeout(resolve, 500));
    const { data } = await chrome.call('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: size, scale: 1 }, captureBeyondViewport: false });
    writeFileSync(join(iconsDir, file), Buffer.from(data, 'base64'));
    console.log(`wrote ${file}`);
  }
} finally {
  await chrome.close();
}
