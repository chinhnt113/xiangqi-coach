// Headless Chrome check of the built app at a 375x812 phone viewport:
// 1. plays a full Learn-mode game as Red against level 1 through the board's tap targets (moves suggested by the engine through the ?test hook; one deliberately bad move to make the coach stop, then "Xem lý do" and "Đi lại");
// 2. plays a short Rated game with one bad move and resigns, and checks the rating change;
// 3. opens the review of the first game from History and checks that the summary and per-move notes render and that stepping works;
// 4. checks the puzzle task and move progress, then solves a three-move puzzle by tapping squares, after one deliberate wrong move whose feedback and take-back it checks, and checks the rating change;
// 5. completes the first move step of a lesson and checks that the lesson list shows it in progress;
// 6. opens Progress and checks the rating chart (game and puzzle markers), the rating with its RD, the weekly habits chart and list;
// 7. leaves a running Rated game for another page, accepts the warning and checks that the game is saved as a resignation;
// 8. reloads the page on Play during a Rated game and checks that the next start records it as a resignation and shows the notice there;
// 9. opens Settings and checks that the credits link to the shipped puzzle sources with the MIT notice;
// 10. reloads offline and checks that the service worker serves the app, the engine and the puzzle data;
// and asserts that no visible text shows a FEN, a UCI move or a square name, and that the bottom bar fits 375 px. Prints the measured timings.
// Usage: node scripts/check-app-headless.mjs [url]   (default http://localhost:8772/xiangqi-coach/). Starts app/serve.py when nothing answers at the URL, and stops it at the end. Run npm run build:app first.
// Env: CHROME_BIN, APP_TIMEOUT_MS (default 600 s), APP_SCREENSHOTS_DIR (save PNGs of key screens there).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChrome, sleep } from '../app/tools/chrome-cdp.mjs';

const baseUrl = process.argv[2] ?? 'http://localhost:8772/xiangqi-coach/';
const timeoutMs = Number(process.env.APP_TIMEOUT_MS ?? 600_000);
const screenshotsDir = process.env.APP_SCREENSHOTS_DIR;
const deadline = Date.now() + timeoutMs;
const MAX_PLIES = 400;

// Text a learner must never see: UCI moves, square names, FEN placement.
const FORBIDDEN = [
  { name: 'UCI move', pattern: /\b[a-i][0-9][a-i][0-9]\b/ },
  { name: 'square name', pattern: /\b[a-i][0-9]\b/ },
  { name: 'FEN', pattern: /[1-9a-zA-Z]{1,9}(\/[1-9a-zA-Z]{1,9}){4,}/ },
];

async function startServerIfNeeded() {
  try {
    await fetch(baseUrl);
    return null;
  } catch {
    // Nothing answers: start our own server.
  }
  const server = spawn('python3', ['app/serve.py', new URL(baseUrl).port || '80'], { stdio: 'ignore' });
  for (let attempt = 0; attempt < 50; attempt++) {
    await sleep(200);
    try {
      await fetch(baseUrl);
      return server;
    } catch {
      // still starting
    }
  }
  server.kill();
  throw new Error(`app/serve.py did not answer at ${baseUrl}`);
}

async function run(chrome) {
  const { call, evaluate, on } = chrome;
  const pageErrors = [];
  on('Runtime.exceptionThrown', (params) => pageErrors.push(params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text));
  const consoleLog = [];
  on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'warning' || params.type === 'error') consoleLog.push(params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '));
  });
  on('Page.javascriptDialogOpening', () => void call('Page.handleJavaScriptDialog', { accept: true }));
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });

  const waitFor = async (description, expression, budgetMs = 120_000) => {
    const until = Math.min(deadline, Date.now() + budgetMs);
    while (Date.now() < until) {
      const value = await evaluate(expression).catch(() => undefined);
      if (value) return value;
      if (pageErrors.length) throw new Error(`page error while waiting for ${description}: ${pageErrors.join(' | ')}`);
      await sleep(200);
    }
    const page = await evaluate(`document.querySelector('main')?.innerText.slice(0, 400)`).catch(() => '(unreadable)');
    throw new Error(`timed out waiting for ${description}. Page: ${JSON.stringify(page)}. Console: ${JSON.stringify(consoleLog.slice(-5))}`);
  };
  const click = (selector) =>
    evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('missing ${selector}'); el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); return true; })()`);
  const tapMove = async (uci) => {
    await click(`[data-square="${uci.slice(0, 2)}"]`);
    await click(`[data-square="${uci.slice(2, 4)}"]`);
  };
  const state = () => evaluate('window.xqTest.state()');
  const checkVisibleText = async (where) => {
    const text = await evaluate('document.body.innerText');
    for (const { name, pattern } of FORBIDDEN) {
      const match = pattern.exec(text);
      if (match) throw new Error(`${where}: visible text shows a ${name}: "${match[0]}" in "${text.slice(Math.max(0, match.index - 40), match.index + 40)}"`);
    }
  };
  const screenshot = async (name) => {
    if (!screenshotsDir) return;
    mkdirSync(screenshotsDir, { recursive: true });
    const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    writeFileSync(join(screenshotsDir, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const isolatedUrl = (hash) => `${baseUrl}?test=1${hash}`;

  // Home renders without the engine.
  await call('Page.navigate', { url: isolatedUrl('#/') });
  await waitFor('home page', `document.querySelector('[data-testid=rating]')?.textContent`, 30_000);
  await screenshot('1-home');
  await checkVisibleText('home');

  // 1. Learn game against level 1.
  await call('Page.navigate', { url: isolatedUrl('#/play') });
  await waitFor('engine and game setup', `self.crossOriginIsolated && document.querySelector('[data-action=start]')`, 180_000);
  await evaluate(`(() => { const s = document.querySelector('select[name=level]'); s.value = '1'; return true; })()`);
  await screenshot('2-setup');
  await click('[data-action=start]');

  let stops = 0;
  let badMovePlayed = false;
  let lastChecked = -1;
  for (;;) {
    const s = await waitFor('the player turn or the end', `(() => { const s = window.xqTest.state(); return s && ['player', 'stopped', 'over'].includes(s.phase) && s; })()`, 120_000);
    if (s.phase === 'over') break;
    if (s.plies > MAX_PLIES) throw new Error(`game still running after ${MAX_PLIES} plies`);
    if (s.phase === 'stopped') {
      stops += 1;
      await screenshot('4-coach-stop');
      await checkVisibleText('coach stop');
      if (stops === 1) {
        await click('[data-action=reasons]');
        await waitFor('reason notes', `document.querySelectorAll('[data-testid=coach-stop] .note').length > 0`, 10_000);
        await screenshot('5-coach-reasons');
        await checkVisibleText('coach reasons');
        await click('[data-action=take-back]');
      } else {
        await click('[data-action=keep]');
      }
      await waitFor('the coach to resume', `window.xqTest.state()?.phase !== 'stopped'`, 10_000);
      continue;
    }
    // Player's turn. The third Red move is the engine's worst move, to make the coach stop.
    const bad = !badMovePlayed && s.plies === 4;
    badMovePlayed ||= bad;
    if (s.plies === 2) await screenshot('3-play');
    if (s.plies - lastChecked >= 10) {
      await checkVisibleText(`play at ply ${s.plies}`);
      lastChecked = s.plies;
    }
    const move = await evaluate(`window.xqTest.suggest(${JSON.stringify(bad ? 'worst' : 'best')})`);
    await tapMove(move);
    await waitFor('the move to register', `(() => { const s = window.xqTest.state(); return s.plies !== ${s.plies} || s.phase !== 'player'; })()`, 10_000);
  }
  if (stops === 0) throw new Error('the coach never stopped, not even after the worst move');
  const learnEnd = await waitFor('the saved Learn game', `document.querySelector('[data-action=review]')?.getAttribute('href')`, 30_000);
  const endText = await evaluate(`document.querySelector('[data-testid=game-end] h2').textContent`);
  const learnPlies = (await state()).plies;
  await screenshot('6-game-end');
  await checkVisibleText('game end');

  // 2. Rated game: one move, then resign.
  await click('[data-testid=game-end] [data-action=new-game]');
  await waitFor('the setup form', `document.querySelector('[data-action=start]')`, 10_000);
  await evaluate(`(() => { document.querySelector('select[name=level]').value = '1'; document.querySelector('input[name=mode][value=rated]').checked = true; return true; })()`);
  await click('[data-action=start]');
  await waitFor('the rated game', `window.xqTest.state()?.phase === 'player'`, 30_000);
  // The engine's worst move: the review run after the game then counts a habit for the Progress chart.
  await tapMove(await evaluate(`window.xqTest.suggest('worst')`));
  await waitFor('the bot reply', `(() => { const s = window.xqTest.state(); return s.phase === 'player' && s.plies === 2; })()`, 60_000);
  await click('[data-action=resign]');
  const ratingText = await waitFor('the rating change', `document.querySelector('[data-testid=rating-change]')?.textContent`, 30_000);
  if (!ratingText.includes('→')) throw new Error(`unexpected rating text: ${ratingText}`);
  await checkVisibleText('rated end');

  // 3. History, then the review of the Learn game.
  await call('Page.navigate', { url: isolatedUrl('#/history') });
  const historyCount = await waitFor('history list', `document.querySelectorAll('[data-testid=history] li').length`, 10_000);
  if (historyCount !== 2) throw new Error(`history shows ${historyCount} games, expected 2`);
  await screenshot('7-history');
  await checkVisibleText('history');
  const playTimings = await evaluate('window.xqTimings');
  // Reload first: the review then runs on a cold search cache, as it would for a game from an earlier visit, and the history must come from storage.
  await call('Page.reload', { ignoreCache: false });
  await waitFor('history list after reload', `document.querySelectorAll('[data-testid=history] li').length === 2`, 30_000);
  await click(`[data-testid=history] a[href="${learnEnd}"]`);
  await waitFor('review progress or summary', `document.querySelector('[data-testid=review-progress], [data-testid=summary-notes]')`, 30_000);
  await waitFor('the review summary', `document.querySelectorAll('[data-testid=summary-notes] .note').length > 0`, 300_000);
  await screenshot('8-review');
  await checkVisibleText('review');
  await click('[data-action=first]');
  await click('[data-action=next]');
  const firstMove = await waitFor('the first move notes', `document.querySelector('.review-move')?.textContent.startsWith('Nước của bạn') && document.querySelectorAll('[data-testid=move-notes] .note').length`, 5_000);
  await click('[data-action=next]');
  await waitFor('the bot move label', `document.querySelector('.review-move')?.textContent.startsWith('Nước của máy')`, 5_000);
  await click('[data-action=last]');
  await checkVisibleText('review end');
  const reviewCount = await evaluate(`document.querySelectorAll('.review-ply .badge').length`);
  const reviewStops = await evaluate(`document.querySelectorAll('.review-ply.grade-mistake, .review-ply.grade-blunder').length`);
  // Every stop the player kept is still in the game, and the review grades it with the same searches.
  if (reviewStops < stops - 1) throw new Error(`the coach stopped on ${stops - 1} kept moves but the review marks ${reviewStops} mistakes`);

  const reloadTimings = await evaluate('window.xqTimings');

  // Five nav entries fit the phone width without scrolling.
  const nav = await evaluate(`(() => { const n = document.querySelector('.bottom-nav'); return { items: n.querySelectorAll('.nav-item').length, fits: n.scrollWidth <= n.clientWidth }; })()`);
  if (nav.items !== 5 || !nav.fits) throw new Error(`bottom bar: ${JSON.stringify(nav)}`);

  // 4. A three-move puzzle: one wrong move first, then the solution, by tapping squares.
  await call('Page.navigate', { url: isolatedUrl('#/puzzles') });
  await waitFor('puzzle list', `document.querySelectorAll('[data-testid=puzzle-list] li').length > 0`, 30_000);
  await screenshot('9-puzzles');
  await checkVisibleText('puzzle list');
  const puzzleId = await evaluate(`fetch('data/puzzles.json').then((r) => r.json()).then((list) => list.find((p) => p.solution.length === 3).id)`);
  await call('Page.navigate', { url: isolatedUrl(`#/puzzles/${puzzleId}`) });
  const firstStep = await waitFor('the puzzle board', `(() => { const p = window.xqTest.puzzle(); return p?.phase === 'player' && p; })()`, 10_000);
  // The task (goal and move count) and the move progress are on screen before the first move.
  const task = await evaluate(`document.querySelector('[data-testid=puzzle-task]')?.textContent ?? ''`);
  if (!/^Đề bài: (chiếu bí|thắng quân) trong 2 nước của bạn/.test(task)) throw new Error(`unexpected puzzle task: ${task}`);
  const progress = await evaluate(`document.querySelector('[data-testid=puzzle-status]')?.textContent ?? ''`);
  if (progress !== 'Đến lượt bạn: nước 1/2.') throw new Error(`unexpected puzzle progress: ${progress}`);
  await tapMove(firstStep.legalMoves.find((move) => move !== firstStep.expected));
  const wrongText = await waitFor('wrong-move feedback', `document.querySelector('[data-testid=puzzle-wrong]')?.textContent`, 10_000);
  if (!wrongText.startsWith('Chưa phải đáp án.')) throw new Error(`unexpected wrong-move feedback: ${wrongText}`);
  await screenshot('10-puzzle-wrong');
  await checkVisibleText('puzzle wrong move');
  await click('[data-action=retry]');
  await waitFor('the take-back', `window.xqTest.puzzle()?.phase === 'player'`, 5_000);
  await click('[data-action=hint]');
  await waitFor('the first hint', `document.querySelectorAll('[data-testid=puzzle-hints] li').length === 1`, 5_000);
  await checkVisibleText('puzzle hint');
  for (let moves = 0; ; moves++) {
    const p = await waitFor('the puzzle turn', `(() => { const p = window.xqTest.puzzle(); return p && ['player', 'solved'].includes(p.phase) && p; })()`, 10_000);
    if (p.phase === 'solved') break;
    if (moves > 5) throw new Error('puzzle not solved after 5 moves');
    await tapMove(p.expected);
    await waitFor('the solution move', `(() => { const q = window.xqTest.puzzle(); return q.phase === 'solved' || (q.phase === 'player' && q.expected !== ${JSON.stringify(p.expected)}); })()`, 10_000);
  }
  const puzzleRating = await waitFor('the puzzle rating change', `document.querySelector('[data-testid=puzzle-rating]')?.textContent`, 10_000);
  if (!puzzleRating.includes('→')) throw new Error(`the first try did not change the rating: ${puzzleRating}`);
  await screenshot('11-puzzle-solved');
  await checkVisibleText('puzzle solved');

  // 5. A lesson: the text screen, then the first move step.
  const lessonId = 'pieces-chariot-cannon';
  const lessonStep = await evaluate(`fetch('data/lessons.json').then((r) => r.json()).then((list) => list.find((l) => l.id === '${lessonId}').steps.find((s) => s.kind === 'move'))`);
  await call('Page.navigate', { url: isolatedUrl(`#/lessons/${lessonId}`) });
  await waitFor('the lesson text', `document.querySelector('[data-action=lesson-next]')`, 10_000);
  await checkVisibleText('lesson text');
  await click('[data-action=lesson-next]');
  await waitFor('the lesson move step', `document.querySelector('.board .hit') && !document.querySelector('[data-action=lesson-next]')`, 5_000);
  await tapMove(lessonStep.accept[0]);
  const lessonCorrect = await waitFor('the lesson feedback', `document.querySelector('[data-testid=lesson-correct]')?.textContent`, 5_000);
  if (lessonCorrect !== lessonStep.correct) throw new Error(`unexpected lesson feedback: ${lessonCorrect}`);
  await screenshot('12-lesson-step');
  await checkVisibleText('lesson step');
  await call('Page.navigate', { url: isolatedUrl('#/lessons') });
  await waitFor('the lesson in progress', `[...document.querySelectorAll('[data-testid=lesson-list] a')].some((a) => a.textContent.includes('Đang học'))`, 10_000);
  await checkVisibleText('lesson list');

  // 6. Progress.
  await call('Page.navigate', { url: isolatedUrl('#/progress') });
  const chart = await waitFor('the rating chart', `(() => { const c = document.querySelector('[data-testid=rating-chart]'); return c && { games: c.querySelectorAll('.point-game').length, puzzles: c.querySelectorAll('.point-puzzle').length }; })()`, 10_000);
  if (chart.games < 1 || chart.puzzles < 1) throw new Error(`rating chart markers: ${JSON.stringify(chart)}`);
  const progressRating = await evaluate(`document.querySelector('[data-testid=progress-rating]').textContent`);
  if (!/^\d+ ± \d+$/.test(progressRating)) throw new Error(`unexpected rating text: ${progressRating}`);
  const habitWeeks = await evaluate(`document.querySelectorAll('[data-testid=weekly-habits] li').length`);
  if (habitWeeks < 1) throw new Error('no week of habits although games were played');
  // Games without counts are counted at once when the engine is loaded, or after a tap when it is not.
  if (await evaluate(`Boolean(document.querySelector('[data-action=count-habits]'))`)) await click('[data-action=count-habits]');
  const habitBars = await waitFor('the habit chart with a bar', `document.querySelectorAll('[data-testid=habit-chart] .habit-bar').length`, 60_000);
  await screenshot('13-progress');
  await checkVisibleText('progress');

  // 7. Leaving a running Rated game counts as a resignation (the dialog handler accepts the warning).
  await call('Page.navigate', { url: isolatedUrl('#/play') });
  await waitFor('the setup form', `document.querySelector('[data-action=start]')`, 30_000);
  await evaluate(`(() => { document.querySelector('select[name=level]').value = '1'; document.querySelector('input[name=mode][value=rated]').checked = true; return true; })()`);
  await click('[data-action=start]');
  await waitFor('the rated game', `window.xqTest.state()?.phase === 'player'`, 30_000);
  await tapMove(await evaluate(`window.xqTest.suggest('best')`));
  await waitFor('the bot reply', `(() => { const s = window.xqTest.state(); return s.phase === 'player' && s.plies === 2; })()`, 60_000);
  await call('Page.navigate', { url: isolatedUrl('#/history') });
  await waitFor('the abandoned game in history', `document.querySelectorAll('[data-testid=history] li').length === 3`, 30_000);
  const abandoned = await evaluate(`document.querySelector('[data-testid=history] li').textContent`);
  if (!abandoned.includes('đầu hàng') || !abandoned.includes('điểm')) throw new Error(`abandoned Rated game not saved as a rated resignation: ${abandoned}`);

  // 8. A reload during a Rated game does not escape the loss: the next start records the resignation.
  await call('Page.navigate', { url: isolatedUrl('#/play') });
  // Play still shows the end of the game left in step 7.
  await waitFor('the end of the left game', `document.querySelector('[data-testid=game-end] [data-action=new-game]')`, 30_000);
  await click('[data-testid=game-end] [data-action=new-game]');
  await waitFor('the setup form', `document.querySelector('[data-action=start]')`, 30_000);
  await evaluate(`(() => { document.querySelector('select[name=level]').value = '1'; document.querySelector('input[name=mode][value=rated]').checked = true; return true; })()`);
  await click('[data-action=start]');
  await waitFor('the rated game', `window.xqTest.state()?.phase === 'player'`, 30_000);
  await tapMove(await evaluate(`window.xqTest.suggest('best')`));
  await waitFor('the bot reply', `(() => { const s = window.xqTest.state(); return s.phase === 'player' && s.plies === 2; })()`, 60_000);
  // The page reloads on Play: the notice must show there, over whatever page opens first.
  await call('Page.reload', { ignoreCache: false });
  await waitFor('the app after the reload', `location.hash === '#/play' && document.querySelector('main .page-view')`, 30_000);
  const recovered = await waitFor('the recovered game notice', `(() => { const n = document.querySelector('[data-testid=recovered-game]'); return n && !n.hidden && n.textContent; })()`, 30_000);
  if (!recovered.includes('đầu hàng') || !recovered.includes('→')) throw new Error(`unexpected recovery notice: ${recovered}`);
  await checkVisibleText('recovered game notice');
  await call('Page.navigate', { url: isolatedUrl('#/history') });
  await waitFor('the reloaded game in history', `document.querySelectorAll('[data-testid=history] li').length === 4`, 30_000);
  const reloaded = await evaluate(`document.querySelector('[data-testid=history] li').textContent`);
  if (!reloaded.includes('đầu hàng') || !reloaded.includes('điểm')) throw new Error(`reloaded Rated game not saved as a rated resignation: ${reloaded}`);

  // 9. Credits: the puzzle sources and their MIT notice ship with the app and Settings links to them.
  await call('Page.navigate', { url: isolatedUrl('#/settings') });
  const sourcesHref = await waitFor('the credits', `document.querySelector('[data-testid=credits] a[href="data/puzzle-sources.txt"]')?.getAttribute('href')`, 10_000);
  const sources = await evaluate(`fetch(${JSON.stringify(sourcesHref)}).then((r) => r.ok ? r.text() : '')`);
  if (!sources.includes('MIT License') || !sources.includes('CC0')) throw new Error('the shipped puzzle sources lack the license notices');
  await checkVisibleText('settings');

  // 10. Offline: the service worker serves the shell and the engine from its caches.
  await call('Network.enable');
  await call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await call('Page.navigate', { url: isolatedUrl('#/play') });
  await call('Page.reload', { ignoreCache: false });
  await waitFor('the engine offline', `self.crossOriginIsolated && navigator.serviceWorker.controller && document.querySelector('[data-action=start]')`, 60_000);
  await call('Page.navigate', { url: isolatedUrl('#/puzzles') });
  await waitFor('the puzzles offline', `document.querySelectorAll('[data-testid=puzzle-list] li').length > 0`, 10_000);
  await call('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  if (pageErrors.length) throw new Error(`page errors: ${pageErrors.join(' | ')}`);
  const timings = { ...playTimings, engineLoadAfterReloadMs: reloadTimings.engineLoadMs, gameReviews: reloadTimings.gameReviews };
  const avg = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);
  const max = (list) => (list.length ? Math.max(...list) : null);
  console.log(
    JSON.stringify(
      {
        learnGame: { plies: learnPlies, end: endText, coachStops: stops },
        ratedGame: ratingText,
        review: { gradedMoves: reviewCount, mistakes: reviewStops, firstMoveNotes: firstMove },
        puzzle: { id: puzzleId, wrongMove: wrongText, rating: puzzleRating },
        lesson: lessonCorrect,
        progress: { rating: progressRating, chart, habitWeeks, habitBars },
        abandonedRatedGame: abandoned,
        reloadedRatedGame: { notice: recovered, history: reloaded },
        timings: {
          engineLoadMs: timings.engineLoadMs,
          engineLoadAfterReloadMs: timings.engineLoadAfterReloadMs,
          botMoveMs: { count: timings.botMoveMs.length, avg: avg(timings.botMoveMs), max: max(timings.botMoveMs) },
          coachPrefetchMs: { count: timings.coachPrefetchMs.length, avg: avg(timings.coachPrefetchMs), max: max(timings.coachPrefetchMs) },
          learnReviewMs: { count: timings.learnReviewMs.length, avg: avg(timings.learnReviewMs), max: max(timings.learnReviewMs) },
          gameReviews: timings.gameReviews,
        },
      },
      null,
      2,
    ),
  );
}

let server = null;
let chrome = null;
try {
  server = await startServerIfNeeded();
  chrome = await launchChrome();
  await run(chrome);
  console.log('check:app passed');
} catch (error) {
  console.error(`check:app failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await chrome?.close();
  server?.kill();
}
