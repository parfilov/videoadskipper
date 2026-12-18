// The same video element can be reused for a mid-roll and the main video.
const contentSources = new WeakMap();
document.addEventListener('timeupdate', ({target}) => {
  if (!(target instanceof HTMLVideoElement) || !target.currentSrc || target.paused) return;
  const player = target.closest('#movie_player');
  if (player && !globalThis.videoService.isAd(player)) contentSources.set(target, target.currentSrc);
}, true);

const skipSelectors = [
  'button.ytp-skip-ad-button',
  'button.ytp-ad-skip-button-modern',
  'button.ytp-ad-skip-button',
  '.ytp-ad-skip-button-container button',
  '.ytp-skip-ad-button button'
];
const visible = element => element.checkVisibility({opacityProperty: true, visibilityProperty: true});
const seconds = n => Number.isFinite(n) ? n.toFixed(2) : String(n);

// Only log playback properties. Do not copy URLs, video IDs or page text into the log.
function videoInfo(video) {
  const ranges = video.seekable;
  const end = ranges.length ? seconds(ranges.end(ranges.length - 1)) : 'нет';
  const state = video.ended ? 'завершено' : video.paused ? 'пауза' : video.seeking ? 'перемотка' : 'воспроизведение';
  return state + ', t=' + seconds(video.currentTime) + '/' + seconds(video.duration) +
    ', скорость=' + video.playbackRate + '×, доступно до ' + end + ', readyState=' + video.readyState + ', видно=' + visible(video);
}

function adVideo(player, log) {
  const reject = reason => log('Перемотка отменена — ' + reason);
  if (!player.classList.contains('ad-showing')) return reject('нет класса ad-showing');
  const candidates = [...player.querySelectorAll('.html5-video-container video.html5-main-video')];
  const videos = candidates.filter(v => !v.paused && !v.ended && visible(v));
  if (videos.length !== 1) {
    const total = player.querySelectorAll('video').length;
    return reject('видео в плеере=' + total + ', основных=' + candidates.length +
      ', активных=' + videos.length + '. ' + candidates.slice(0, 3).map(videoInfo).join(' | '));
  }
  const [video] = videos;
  log('Видео — ' + videoInfo(video));
  if (!video.currentSrc) return reject('источник не задан');
  if (video.currentSrc === contentSources.get(video)) return reject('источник совпадает с основным видео');
  if (!Number.isFinite(video.duration) || video.duration <= 0) return reject('длительность неизвестна');
  return video;
}

function blockedBy(button) {
  if (button.matches(':disabled')) return 'disabled';
  if (button.closest('[aria-disabled="true"]')) return 'aria-disabled';
  if (button.closest('[hidden]')) return 'hidden';
  if (button.closest('[inert]')) return 'inert';
  const style = getComputedStyle(button);
  if (style.pointerEvents === 'none') return 'pointer-events: none';
  if (!visible(button)) {
    return 'скрыта кнопка или родитель (display=' + style.display +
      ', visibility=' + style.visibility + ', opacity=' + style.opacity + ')';
  }
  if (!button.offsetWidth || !button.offsetHeight) return 'нулевой размер';
}

// Each site registers one adapter in the extension's isolated world.
globalThis.videoService = {
  player() {
    return document.querySelector('#movie_player');
  },
  isAd(player) {
    return player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
  },
  adState(player) {
    return ['ad-showing', 'ad-interrupting'].filter(c => player.classList.contains(c)).join(' ');
  },
  isSkipStyleTarget(element) {
    return element.matches('.ytp-skip-ad, .ytp-skip-ad-button, .ytp-ad-skip-button-container, ' +
      '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-player-overlay-layout__skip-or-preview-container');
  },
  media(player) {
    const videos = player.querySelectorAll('.html5-video-container video.html5-main-video');
    const video = videos.length === 1 ? videos[0] : [...videos].find(v => !v.paused && visible(v));
    if (video && video.currentSrc !== contentSources.get(video)) return video;
  },
  prepareFallback(player, button, log, onSeek) {
    const reject = reason => log('Перемотка отменена — ' + reason);
    if (!button.closest('.video-ads, .ytp-ad-module')) return reject('кнопка вне рекламного блока');
    const video = adVideo(player, log);
    if (!video) return;
    const {currentSrc, duration, currentTime} = video;
    return () => {
      const current = adVideo(player, log);
      if (!current) return;
      if (current !== video) return reject('элемент видео заменён');
      if (video.currentSrc !== currentSrc) return reject('сменился источник');
      if (video.duration !== duration) return reject('изменилась длительность');
      if (video.seeking) return reject('уже идёт перемотка');
      if (video.currentTime <= currentTime) return 'waiting';
      if (!button.closest('.video-ads, .ytp-ad-module')) return reject('кнопка вне рекламного блока');
      const ranges = video.seekable;
      if (!ranges.length || ranges.end(ranges.length - 1) < duration - 0.1) {
        return reject('конец ролика недоступен');
      }
      const position = video.currentTime;
      video.currentTime = duration;
      onSeek(video, position);
      log('Запрошена перемотка до ' + seconds(duration) + ' с');
    };
  },
  skipButton(player, report) {
    const buttons = player.querySelectorAll(skipSelectors.join(','));
    const reasons = new Set();
    for (const button of buttons) {
      const reason = blockedBy(button);
      if (reason) {
        reasons.add(reason);
        continue;
      }
      report?.('доступна (' + skipSelectors.find(selector => button.matches(selector)) + ')');
      return button;
    }
    report?.(buttons.length ? 'найдено ' + buttons.length + ', недоступно — ' + [...reasons].join(', ') :
      'не найдена в плеере');
  }
};
