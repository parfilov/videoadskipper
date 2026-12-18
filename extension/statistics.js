// One media source represents one ad, even when the player stays in ad mode.
// Element references and source URLs never leave the content script.
const SEEK_WINDOW_MS = 12000;

class AdTracker {
  constructor(record, log = () => {}) {
    this.record = record;
    this.log = log;
  }

  get waiting() {
    const ad = this.current;
    return ad?.action?.method === 'seek' && !ad.done && !ad.action.expired;
  }

  trace(message) {
    const ms = Math.round(performance.now() - this.current.action.at);
    this.log('После перемотки +' + ms + ' мс — ' + message);
  }

  checkDeadline() {
    if (!this.waiting) return;
    const action = this.current.action;
    if (performance.now() - action.at > SEEK_WINDOW_MS) {
      action.expired = true;
      this.trace('нет подтверждения за 12 с, пропуск не зачтён');
    }
  }

  // A stale skip control may be replaced several times while the media element
  // is empty. Continue observing the original action, independent of the DOM node.
  observeSeek(video, available) {
    const ad = this.current;
    const action = ad.action;
    this.checkDeadline();
    if (!available && !action.lostButton) {
      action.lostButton = true;
      this.trace('кнопка стала недоступна');
    }
    const empty = !video || !video.currentSrc || (video.readyState === 0 &&
      video.paused && !Number.isFinite(video.duration) && video.currentTime === 0);
    if (empty && !action.reset) {
      action.reset = true;
      this.trace('сброс видео, ожидание перехода');
    }
    const changed = video && (video.currentSrc !== ad.src || video !== ad.video);
    const restarted = action.reset && video && !video.paused && video.currentTime < action.position;
    if (!empty && video.readyState >= 1 && action.lostButton && (changed || restarted)) {
      this.finish('next');
      this.current = null;
      return false;
    }
    if (this.waiting) {
      const elapsed = performance.now() - action.at;
      if (elapsed >= action.nextReport) {
        action.nextReport = elapsed + 2900;
        const state = video ? 'readyState=' + video.readyState + ', пауза=' + video.paused +
          ', позиция=' + video.currentTime.toFixed(2) : 'видео отсутствует';
        this.trace('ожидание, ' + state + ', кнопка=' + available);
      }
    }
    // After timeout only retry a still-playing original ad, never an empty player.
    return ad.done || !action.expired || empty || changed || video.paused || video.ended || video.seeking;
  }

  // Return true when this video must not receive another automatic click.
  observe(video, available) {
    const ad = this.current;
    if (ad?.action?.method === 'seek') {
      if (this.observeSeek(video, available)) return true;
    } else if (ad?.src && video?.currentSrc &&
        (video.currentSrc !== ad.src || video !== ad.video)) {
      // A replacement while the same button lingers is ambiguous.
      if (!available) this.finish('next');
      this.current = null;
    }
    const current = this.current ??= {available: false, done: false, nearEnd: false};
    current.available ||= available;
    if (!video?.currentSrc || current.done) return current.done;
    if (!current.src) {
      current.video = video;
      current.src = video.currentSrc;
      current.sawStart = video.currentTime <= 2 && !video.ended;
    }
    this.sample(video);
    return false;
  }

  sample(video) {
    const ad = this.current;
    if (!ad || ad.done || ad.video !== video || ad.src !== video.currentSrc) return;
    if (video.currentTime > 0 && !video.paused) ad.played = true;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      ad.nearEnd = video.duration - video.currentTime <= 0.5;
    }
  }

  attempt(method, video = this.current?.video, position = video?.currentTime) {
    const ad = this.current;
    if (!ad || ad.done || ad.manual || this.waiting) return;
    const valid = video && video.currentSrc === ad.src &&
      Number.isFinite(video.duration) && video.duration > 0 && video.playbackRate > 0;
    const remaining = valid ? Math.max(0, video.duration - position) / video.playbackRate : null;
    ad.action = {at: performance.now(), method, remaining, position, nextReport: 1000};
  }

  manualSkip() {
    if (this.current) this.current.manual = true;
  }

  ended(video) {
    if (this.current?.video === video && video.ended && video.currentSrc === this.current.src) {
      this.finish('ended');
    }
  }

  finish(reason) {
    const ad = this.current;
    if (!ad || ad.done) return;
    this.checkDeadline();
    ad.done = true;
    const action = ad.action;
    if (action?.method === 'seek') {
      this.trace({next: 'начался следующий ролик', exit: 'выход из рекламы', ended: 'событие ended'}[reason]);
    }
    if (ad.manual) return;
    if (action) {
      const elapsed = (performance.now() - action.at) / 1000;
      if (action.expired || (action.method === 'click' && elapsed > 1.5)) return;
      // Without metadata only an immediate click response is meaningful.
      if (action.remaining === null && (reason !== 'exit' || elapsed > 0.25)) return;
      if (action.remaining !== null && action.remaining <= elapsed + 0.15) return;
      const saved = Math.max(0, (action.remaining ?? 0) - elapsed);
      this.record('skipped', saved, action.method);
    } else if (!ad.available && ad.sawStart && ad.played && (reason === 'ended' || ad.nearEnd)) {
      this.record('unskippable', 0);
    }
  }

  exit() {
    if (this.current?.video) this.sample(this.current.video);
    this.finish('exit');
    this.clear();
  }

  clear() {
    if (this.waiting) this.trace('наблюдение прервано при смене страницы или плеера');
    this.current = null;
  }
}
