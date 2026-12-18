const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const vm = require('node:vm');

function fixture() {
  let now = 0;
  const source = readFileSync(resolve(__dirname, '../extension/statistics.js'), 'utf8');
  const msg = (key, ...values) => [key, ...values].join(' ');
  const Tracker = vm.runInNewContext(source + '\nAdTracker', {msg, performance: {now: () => now}});
  const outcomes = [], messages = [];
  const tracker = new Tracker((...args) => outcomes.push(args), line => messages.push(line));
  const video = {currentSrc: 'first', playbackRate: 1.5, currentTime: 5.48, duration: 128.86,
    paused: false, ended: false, readyState: 4};
  function seek() {
    tracker.observe(video, true);
    tracker.attempt('click');
    tracker.attempt('seek');
  }
  function reset() {
    Object.assign(video, {currentTime: 0, duration: NaN, readyState: 0, paused: true, playbackRate: 1});
    assert.equal(tracker.observe(video, true), true);
  }
  return {tracker, video, seek, reset, messages, outcomes, advance(ms) { now += ms; }};
}

test('replay the two 1.5x ads with a reset and stale UI for 7139 and 7133 ms', () => {
  const {tracker, video, seek, reset, messages, outcomes, advance} = fixture();
  seek();
  advance(22);
  reset();
  advance(1876);
  tracker.attempt('click');
  advance(5241);
  assert.equal(tracker.observe(video, false), true);
  assert.deepEqual(outcomes, []);
  Object.assign(video, {currentSrc: 'second', currentTime: 0, duration: 152.78,
    paused: false, readyState: 4, playbackRate: 1.5});
  assert.equal(tracker.observe(video, false), false);
  assert.equal(outcomes.length, 1);
  advance(4860);
  video.currentTime = 6.66;
  seek();
  advance(23);
  reset();
  advance(7110);
  tracker.exit();
  tracker.exit();
  assert.equal(outcomes.length, 2);
  assert.ok(Math.abs(outcomes[0][1] - ((128.86 - 5.48) / 1.5 - 7.139)) < 0.001);
  assert.ok(Math.abs(outcomes[1][1] - ((152.78 - 6.66) / 1.5 - 7.133)) < 0.001);
  assert.ok(outcomes.every(([kind, , method]) => kind === 'skipped' && method === 'seek'));
  assert.equal(messages.filter(line => line.includes('videoReset')).length, 2);
  assert.match(messages.join('\n'), /afterSeek 7133 adExit/);
});

test('12 second deadline is checked even when the background timer never fires', () => {
  for (const delay of [11999, 12000, 12001, 30000]) {
    const {tracker, seek, reset, messages, outcomes, advance} = fixture();
    seek();
    reset();
    advance(delay);
    tracker.exit();
    assert.equal(outcomes.length, Number(delay <= 12000));
    assert.equal(messages.some(line => line.includes('timeout')), delay > 12000);
  }
});

test('timeouts unblock live playback but not a stale empty video', () => {
  const {tracker, video, seek, reset, outcomes, advance} = fixture();
  seek();
  advance(7000);
  assert.equal(tracker.observe(video, true), true);
  advance(5001);
  assert.equal(tracker.observe(video, true), false);
  reset();
  tracker.exit();
  assert.deepEqual(outcomes, []);
});

test('reset does not award a skip after navigation, manual intervention or natural expiration', () => {
  for (const reason of ['manual', 'navigation', 'natural']) {
    const {tracker, video, seek, reset, outcomes, advance} = fixture();
    if (reason === 'natural') video.duration = 12;
    seek();
    reset();
    advance(7100);
    if (reason === 'navigation') tracker.clear();
    if (reason === 'manual') tracker.manualSkip();
    tracker.exit();
    assert.deepEqual(outcomes, []);
  }
});
