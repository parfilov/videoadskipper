const {test} = require('node:test');
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {chromium} = require('playwright');

async function browser(t) {
  const dir = process.env.EXTENSION_DIR || resolve(__dirname, '../extension');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', executablePath: process.env.CHROMIUM, headless: true,
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir]
  });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const tab = context.pages()[0];
  return {context, worker, tab};
}

test('background playback, tab mute ownership, skip and popup settings', async t => {
  const {context, worker, tab} = await browser(t);
  await context.route('https://www.youtube.com/**', route => route.fulfill({
    contentType: 'text/html',
    body: `<div id="movie_player"><button disabled class="ytp-skip-ad-button"
      onclick="this.parentElement.className=''; document.title='clicked'">Пропустить</button></div>`
  }));
  await tab.goto('https://www.youtube.com/watch?v=test');
  const popup = await context.newPage();
  await popup.goto(new URL('popup.html', worker.url()).href);
  await popup.waitForSelector('#skip:enabled');
  const player = tab.locator('#movie_player');
  const ad = active => player.evaluate((p, a) => p.classList.toggle('ad-showing', a), active);
  const muted = () => worker.evaluate(async () =>
    (await chrome.tabs.query({})).find(tab => !tab.active).mutedInfo.muted);
  async function checkMute(expected) {
    for (let i = 0; i < 50; i++) {
      if (await muted() === expected) return;
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    assert.equal(await muted(), expected);
  }
  await ad(true);
  await checkMute(true);
  assert.equal(await tab.title(), '');
  await tab.locator('button').evaluate(b => { b.hidden = true; b.disabled = false; });
  await popup.locator('#mute').uncheck();
  await checkMute(false);
  await popup.locator('#mute').check();
  await checkMute(true);
  assert.equal(await tab.title(), '');
  await tab.locator('button').evaluate(b => { b.hidden = false; });
  await tab.waitForFunction(() => document.title === 'clicked');
  await checkMute(false);
  await popup.waitForSelector('#count:text-is("1")');
  await popup.locator('#reset').click();
  await popup.waitForSelector('#count:text-is("0")');
  await popup.locator('#skip').uncheck();
  await popup.reload();
  await popup.waitForSelector('#skip:enabled:not(:checked)');
  await ad(true);
  await checkMute(true);
  await ad(false);
  await checkMute(false);
  await tab.evaluate(() => { document.title = 'playing'; });
  await ad(true);
  await checkMute(true);
  await new Promise(resolve => setTimeout(resolve, 1800));
  assert.equal(await tab.title(), 'playing');
  // Simulate user ownership instead of this extension's mute.
  await worker.evaluate(async () => {
    const get = chrome.tabs.get;
    const update = chrome.tabs.update;
    try {
      chrome.tabs.get = async () => ({mutedInfo: {muted: true, reason: 'user'}});
      chrome.tabs.update = () => { throw Error('unexpected unmute'); };
      await muteTab(1, false);
    } finally {
      chrome.tabs.get = get;
      chrome.tabs.update = update;
    }
  });
  await tab.goto('https://www.youtube.com/other');
  await checkMute(false);
});

async function videoFixture(t) {
  const {context, worker, tab} = await browser(t);
  await context.route('https://www.youtube.com/**', route => {
    const file = route.request().url().endsWith('.webm') ? 'ad.webm' : 'youtube.html';
    return route.fulfill({path: resolve(__dirname, 'fixtures', file)});
  });
  await tab.goto('https://www.youtube.com/watch?v=fixture');
  await tab.evaluate(() => loadVideo());
  await tab.waitForFunction(() => video.currentTime > 0.1);
  const popup = await context.newPage();
  await popup.goto(new URL('popup.html', worker.url()).href);
  await popup.waitForSelector('#skip:enabled');
  assert.equal(await worker.evaluate(async () =>
    (await chrome.tabs.query({active: false})).length), 1);
  return {tab, popup};
}

test('YouTube ignores synthetic clicks, skip the visible ad in the background', async t => {
  const {tab, popup} = await videoFixture(t);
  assert.deepEqual(await tab.evaluate(() => events), []);
  await tab.evaluate(() => { button.parentElement.style.display = ''; });
  await tab.waitForFunction(() => events.includes('auto'), null, {polling: 100});
  await tab.waitForFunction(() => video.ended, null, {polling: 100, timeout: 3500}).catch(async error => {
    console.log(await tab.evaluate(() => ({
      events, paused: video.paused, time: video.currentTime, duration: video.duration,
      visible: video.checkVisibility(), seekable: video.seekable.length && video.seekable.end(0),
      state: video.readyState, hidden: document.hidden
    })));
    throw error;
  });
  assert.deepEqual(await tab.evaluate(() => events), ['auto', 'seek', 'ended']);
  await popup.waitForSelector('#count:text-is("1")');
  await waitForLog(popup, /After seek|После перемотки/);
  const log = await popup.locator('textarea').inputValue();
  assert.match(log, /Sent click #1|Отправлен клик №1/);
  const delay = Number(log.match(/(?:Rechecking after|Повторная проверка через) (\d+) (?:ms|мс)/)[1]);
  assert.ok(delay >= 90 && delay < 650, 'first check after ' + delay + ' ms');
  assert.match(log, /Requested seek to 20.00|Запрошена перемотка до 20.00/);
  assert.match(log, /Ad break ended|Реклама закончилась/);
  assert.doesNotMatch(log, /https?:|blob:|fixture/);
});

test('do not seek after a source change, even if the ad overlay lingers', async t => {
  const {tab, popup} = await videoFixture(t);
  await tab.evaluate(() => {
    button.addEventListener('click', loadVideo, {once: true});
    button.parentElement.style.display = '';
  });
  await tab.waitForFunction(() => events.includes('auto') && video.currentTime > 1.8, null, {polling: 100});
  assert.equal(await tab.evaluate(() => events.includes('seek')), false);
  await waitForLog(popup, /source changed|сменился источник/);
  assert.equal(await popup.locator('#count').textContent(), '0');
});

test('do not seek a known content stream or a video without an available button', async t => {
  const {tab, popup} = await videoFixture(t);
  await tab.waitForFunction(() => video.currentTime > 1.2, null, {polling: 100});
  assert.deepEqual(await tab.evaluate(() => events), []);
  await tab.evaluate(async () => {
    player.className = '';
    await new Promise(resolve => video.addEventListener('timeupdate', resolve, {once: true}));
    player.className = 'ad-showing';
    button.parentElement.style.display = '';
  });
  await tab.waitForFunction(() => events.includes('auto'), null, {polling: 100});
  await waitForLog(popup, /source matches the main video|источник совпадает с основным видео/);
  await tab.waitForTimeout(1000);
  assert.deepEqual(await tab.evaluate(() => events), ['auto']);
});

test('cancel the pending seek when skip is switched off or the button disappears', async t => {
  const {tab, popup} = await videoFixture(t);
  // Switch immediately upon the click instead of polling across a 100 ms timer.
  await tab.exposeFunction('disableSkip', () => popup.evaluate(() => chrome.storage.local.set({skip: false})));
  await tab.evaluate(() => {
    button.addEventListener('click', () => window.disableSkip(), {once: true});
    button.parentElement.style.display = '';
  });
  await popup.waitForSelector('#skip:not(:checked)');
  await tab.waitForTimeout(1100);
  assert.deepEqual(await tab.evaluate(() => events), ['auto']);
  await tab.evaluate(() => {
    button.addEventListener('click', () => { button.parentElement.style.display = 'none'; });
  });
  await popup.locator('#skip').check();
  await tab.waitForFunction(() => events.length === 2, null, {polling: 50});
  await tab.waitForTimeout(1100);
  assert.deepEqual(await tab.evaluate(() => events), ['auto', 'auto']);
  await waitForLog(popup, /Seek canceled — auto-skip disabled|Перемотка отменена — автопропуск выключен/);
  await waitForLog(popup, /Seek canceled — button unavailable|Перемотка отменена — кнопка недоступна/);
  assert.equal(await popup.locator('#count').textContent(), '0');
  assert.match(await popup.locator('#saved').textContent(), /^0 [sс]$/);
});

async function waitForLog(popup, pattern) {
  await popup.waitForFunction(source => new RegExp(source).test(document.querySelector('textarea').value), pattern.source);

}

test('diagnostics survive reopening, report blocked buttons, copy and clear independently', async t => {
  const {tab, popup} = await videoFixture(t);
  await waitForLog(popup, /button or parent hidden|скрыта кнопка или родитель/);
  await tab.evaluate(() => {
    document.title = 'private-title';
    button.style.pointerEvents = 'none';
    button.parentElement.style.display = '';
  });
  await waitForLog(popup, /pointer-events: none/);
  await tab.evaluate(() => { button.disabled = true; });
  await waitForLog(popup, /unavailable — disabled|недоступно — disabled/);
  await tab.evaluate(() => { button.remove(); });
  await waitForLog(popup, /not found in player|не найдена в плеере/);
  await popup.reload();
  await popup.locator('summary').click();
  await waitForLog(popup, /not found in player|не найдена в плеере/);
  const log = await popup.locator('textarea').inputValue();
  assert.match(log, /Started v|Запуск v/);
  assert.match(log, /Ad — ad-showing ad-interrupting|Реклама — ad-showing ad-interrupting/);
  assert.match(log, /pointer-events: none/);
  assert.doesNotMatch(log, /private-title|fixture|https?:|blob:|Sent click|Отправлен клик/);
  // Do not touch the system clipboard during a test.
  await popup.evaluate(() => {
    navigator.clipboard.writeText = async text => { window.copied = text; };
  });
  await popup.locator('#copy').click();
  assert.equal(await popup.evaluate(() => window.copied), log);
  await popup.locator('#clear').click();
  await popup.waitForSelector('#copy:disabled');
  assert.equal(await popup.locator('textarea').inputValue(), '');
  assert.equal(await popup.locator('#skip').isChecked(), true);
  await popup.reload();
  await popup.waitForSelector('#skip:enabled');
  assert.equal(await popup.locator('textarea').inputValue(), '');
});

test('session log is bounded and keeps writes from concurrent tabs', async t => {
  const {tab, popup} = await videoFixture(t);
  await waitForLog(popup, /button or parent hidden|скрыта кнопка или родитель/);
  await popup.evaluate(() => chrome.storage.session.set({
    log: Array.from({length: 200}, (_, i) => 'entry-' + i)
  }));
  const second = await tab.context().newPage();
  await Promise.all([
    second.goto('https://www.youtube.com/watch?v=another'),
    tab.evaluate(() => { button.remove(); })
  ]);
  await waitForLog(popup, /not found in player|не найдена в плеере/);
  await waitForLog(popup, /button or parent hidden|скрыта кнопка или родитель/);
  const lines = await popup.evaluate(async () => (await chrome.storage.session.get('log')).log);
  assert.equal(lines.length, 200);
  assert.ok(!lines.includes('entry-0'));
  assert.equal(new Set(lines.map(line => line.match(/#\d+/)?.[0]).filter(Boolean)).size, 2);
});

async function readStats(popup) {
  return popup.evaluate(async () => (await chrome.storage.local.get('stats')).stats);
}

test('two ads in one break, accounting for playback speed and one mute interval', async t => {
  const {tab, popup} = await videoFixture(t);
  await tab.evaluate(() => {
    video.playbackRate = 1.5;
    // Simulate the next spot starting without leaving ad mode.
    video.addEventListener('ended', async event => {
      event.stopImmediatePropagation();
      button.parentElement.style.display = 'none';
      await loadVideo();
      video.playbackRate = 2;
      video.addEventListener('timeupdate', () => {
        button.parentElement.style.display = '';
      }, {once: true});
    }, {capture: true, once: true});
    button.parentElement.style.display = '';
  });
  await popup.waitForSelector('#count:text-is("2")');
  await waitForLog(popup, /restore sound|восстановить звук/);
  const log = await popup.locator('textarea').inputValue();
  const stats = await readStats(popup);
  assert.equal(stats.unskippable, 0);
  assert.ok(stats.savedSeconds > 18 && stats.savedSeconds < 23.34, stats.savedSeconds);
  assert.equal((log.match(/mute tab|отключить звук/g) ?? []).length, 1);
  assert.equal((log.match(/restore sound|восстановить звук/g) ?? []).length, 1);
  assert.equal((log.match(/Skip confirmed|Пропуск подтверждён/g) ?? []).length, 2);
  assert.equal(await tab.evaluate(() => events.filter(e => e === 'seek').length), 2);
  await popup.reload();
  await popup.waitForSelector('#count:text-is("2")');
  assert.equal(await popup.locator('#saved').textContent(), Math.round(stats.savedSeconds) + ' ' + await popup.evaluate(() => chrome.i18n.getMessage('seconds')));
  await popup.locator('summary').click();
  assert.ok(await popup.evaluate(() => document.body.offsetHeight < 600));
  await popup.locator('#reset').click();
  await popup.waitForSelector('#count:text-is("0")');
  assert.deepEqual(await readStats(popup), {skipped: 0, unskippable: 0, savedSeconds: 0});
});

test('completed ad without an available button is separate, even when auto skip is off', async t => {
  const {tab, popup} = await videoFixture(t);
  await popup.locator('#skip').uncheck();
  await tab.evaluate(() => { video.playbackRate = 12; });
  await popup.waitForSelector('#unskippable:text-is("1")');
  await waitForLog(popup, /Ad ended without an available Skip button|Ролик завершён без доступной кнопки/);
  assert.deepEqual(await readStats(popup), {skipped: 0, unskippable: 1, savedSeconds: 0});
  assert.deepEqual(await tab.evaluate(() => events), ['ended']);
  await tab.evaluate(async () => {
    player.className = 'ad-showing';
    await loadVideo();
    button.parentElement.style.display = '';
    video.playbackRate = 12;
  });
  await tab.waitForFunction(() => events.length === 2, null, {polling: 100});
  assert.deepEqual(await readStats(popup), {skipped: 0, unskippable: 1, savedSeconds: 0});
  await popup.locator('#reset').click();
  await popup.waitForSelector('#unskippable:text-is("0")');
  assert.equal(await popup.locator('#skip').isChecked(), false);
});

test('legacy clicks, ignored attempts and natural expiration do not become skips', async t => {
  const {tab, popup} = await videoFixture(t);
  await popup.evaluate(() => chrome.storage.local.set({count: 73}));
  await popup.reload();
  await popup.waitForSelector('#skip:enabled');
  assert.equal(await popup.locator('#count').textContent(), '0');
  await tab.evaluate(() => {
    button.parentElement.removeAttribute('style');
    player.querySelector('.video-ads').className = '';
    video.playbackRate = 8;
  });
  await waitForLog(popup, /Sent click #2|Отправлен клик №2/);
  await waitForLog(popup, /Ad break ended|Реклама закончилась/);
  assert.equal(await popup.locator('#count').textContent(), '0');
  assert.equal(await popup.locator('#unskippable').textContent(), '0');
  assert.match(await popup.locator('#saved').textContent(), /^0 [sс]$/);
});

test('a manual skip after an ignored automatic click does not earn credit', async t => {
  const {tab, popup} = await videoFixture(t);
  await tab.evaluate(() => {
    player.querySelector('.video-ads').className = '';
    button.parentElement.style.display = '';
  });
  await waitForLog(popup, /Sent click #1|Отправлен клик №1/);
  await tab.locator('button').click();
  await waitForLog(popup, /Ad break ended|Реклама закончилась/);
  assert.deepEqual(await tab.evaluate(() => events), ['auto', 'manual']);
  assert.equal(await popup.locator('#count').textContent(), '0');
  assert.match(await popup.locator('#saved').textContent(), /^0 [sс]$/);
  assert.equal(await popup.locator('#unskippable').textContent(), '0');
});

test('two delayed resets with a replacement button in a background tab', async t => {
  const {tab, popup} = await videoFixture(t);
  await tab.evaluate(() => {
    video.playbackRate = 1.5;
    let spot = 0;
    // Drop the video before ended fires and keep a replacement skip button on screen.
    video.addEventListener('seeking', () => {
      spot++;
      video.pause();
      video.removeAttribute('src');
      video.load();
      const old = player.querySelector('button');
      const replacement = old.cloneNode(true);
      replacement.addEventListener('click', () => events.push('auto'));
      old.replaceWith(replacement);
      setTimeout(async () => {
        if (spot === 2) {
          player.className = '';
          return;
        }
        replacement.parentElement.style.display = 'none';
        await loadVideo();
        video.playbackRate = 1.5;
        setTimeout(() => { replacement.parentElement.style.display = ''; }, 400);
      }, 7130);
    });
    button.parentElement.style.display = '';
  });
  await waitForLog(popup, /video reset|сброс видео/);
  assert.equal(await popup.locator('#count').textContent(), '0');
  await popup.waitForSelector('#count:text-is("2")', {timeout: 22000});
  await waitForLog(popup, /restore sound|восстановить звук/);
  const log = await popup.locator('textarea').inputValue();
  const stats = await readStats(popup);
  assert.deepEqual(await tab.evaluate(() => events), ['auto', 'seek', 'auto', 'seek']);
  assert.equal((log.match(/video reset|сброс видео/g) ?? []).length, 2);
  assert.equal((log.match(/Skip confirmed|Пропуск подтверждён/g) ?? []).length, 2);
  assert.equal((log.match(/restore sound|восстановить звук/g) ?? []).length, 1);
  assert.match(log, /next video started|начался следующий ролик/);
  assert.match(log, /left ad mode|выход из рекламы/);
  assert.doesNotMatch(log, /Seek canceled|no confirmation|Error —|Перемотка отменена|нет подтверждения|Ошибка —|blob:|https?:/);
  assert.equal(stats.unskippable, 0);
  assert.ok(stats.savedSeconds > 7 && stats.savedSeconds < 13, stats.savedSeconds);
});

test('popup, description and diagnostic log follow Chrome UI language', async t => {
  const {popup} = await videoFixture(t);
  await waitForLog(popup, /button or parent hidden|скрыта кнопка или родитель/);
  const result = await popup.evaluate(() => ({
    ui: chrome.i18n.getUILanguage(),
    lang: document.documentElement.lang,
    description: chrome.runtime.getManifest().description,
    label: document.querySelector('label').innerText.trim(),
    copy: document.querySelector('#copy').textContent,
    log: document.querySelector('textarea').value,
    time: formatTime(3661)
  }));
  const ru = /^ru(?:-|$)/i.test(result.ui);
  assert.equal(result.lang, ru ? 'ru' : 'en');
  assert.equal(result.label, ru ? 'Пропускать рекламу' : 'Automatically skip ads');
  assert.equal(result.copy, ru ? 'Скопировать журнал' : 'Copy log');
  assert.equal(result.time, ru ? '1 ч 1 мин 1 с' : '1 h 1 min 1 s');
  assert.match(result.description, ru ? /рекламу/ : /YouTube ads/);
  assert.match(result.log, ru ? /Запуск v/ : /Started v/);
  assert.doesNotMatch(result.log, /\$\w+\$|__MSG_/);
});
