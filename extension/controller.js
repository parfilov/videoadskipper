(() => {
  const service = globalThis.videoService;
  let options, player, timer, sentMute = false;
  let activeButton, fallbackTimer, lastClick = -Infinity, clicks = 0;
  let adState = '', buttonState = '', lastError = '';
  const tracker = new AdTracker((kind, saved, method) => {
    const summary = kind === 'skipped'
      ? 'Пропуск подтверждён (' + (method === 'seek' ? 'перемотка' : 'клик') + '), сэкономлено ≈ ' + saved.toFixed(2) + ' с'
      : 'Ролик завершён без доступной кнопки пропуска';
    log(summary);
    chrome.runtime.sendMessage({type: 'outcome', kind, saved}).then(ok => {
      if (!ok) log('Не удалось записать статистику');
    }).catch(error => reportError('запись статистики', error));
  }, log);
  const observer = new MutationObserver(records => {
    // Ignore frequent inline updates to unrelated elements such as the progress bar.
    if (records.some(r => r.attributeName !== 'style' || service.isSkipStyleTarget?.(r.target))) scan();
  });

  function log(line) {
    if (!chrome.runtime?.id) return;
    console.debug('[Video Ad Skipper]', line);
    chrome.runtime.sendMessage({type: 'log', line, time: Date.now()}).then(ok => {
      if (!ok) console.warn('[Video Ad Skipper] Не удалось сохранить запись');
    }).catch(() => {});
  }

  function reportError(stage, error) {
    // Error messages and stack traces can contain page URLs.
    const message = 'Ошибка — ' + stage + ' (' + error.name + ')';
    if (lastError !== message) {
      log(message);
      console.warn('[Video Ad Skipper]', stage, error);
      lastError = message;
    }
  }

  function reportButton(state) {
    if (state !== buttonState) log('Кнопка — ' + state);
    buttonState = state;
  }

  function resetAttempt(reason) {
    if (fallbackTimer != null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
      log('Перемотка отменена — ' + reason);
    }
    activeButton = null;
    lastClick = -Infinity;
    clicks = 0;
  }

  function setMute(muted) {
    if (muted === sentMute) return;
    sentMute = muted;
    const action = muted ? 'отключить звук' : 'восстановить звук';
    chrome.runtime.sendMessage({type: 'mute', muted}).then(ok => {
      if (!ok && sentMute === muted) sentMute = !muted;
      log('Запрос «' + action + '» ' + (ok ? 'обработан' : 'не выполнен'));
    }).catch(error => {
      sentMute = !muted;
      reportError(action, error);
    });
  }

  function scheduleFallback(button) {
    const fallback = service.prepareFallback?.(player, button, log, (video, position) => {
      tracker.attempt('seek', video, position);
      log('Ожидание подтверждения до 12 с, вкладка=' + document.visibilityState);
    });
    if (!fallback) return;
    const start = performance.now();
    let retries = 0;
    function verify() {
      fallbackTimer = null;
      if (!chrome.runtime?.id) return;
      try {
        log('Повторная проверка через ' + Math.round(performance.now() - start) + ' мс');
        if (!options.skip) return log('Перемотка отменена — автопропуск выключен');
        if (service.player() !== player) return log('Перемотка отменена — плеер заменён');
        if (!service.isAd(player)) return log('Перемотка отменена — реклама закончилась');
        if (service.skipButton(player, reportButton) !== button) {
          return log('Перемотка отменена — кнопка исчезла или изменилась');
        }
        // Background playback may not advance its media clock within 100 ms.
        // Keep the original snapshot and revalidate every guard on each retry.
        if (fallback() === 'waiting') {
          if (retries++ < 2) fallbackTimer = setTimeout(verify, 250);
          else log('Перемотка отменена — позиция не продвинулась');
        }
      } catch (error) {
        reportError('перемотка', error);
      }
    }
    fallbackTimer = setTimeout(verify, 100);
  }

  function scan() {
    try {
      checkPlayer();
    } catch (error) {
      reportError('проверка плеера', error);
    }
  }

  function checkPlayer() {
    if (!chrome.runtime?.id) {
      resetAttempt('расширение отключено');
      observer.disconnect();
      clearInterval(timer);
      return;
    }
    const next = service.player();
    if (next !== player) {
      observer.disconnect();
      player = next;
      resetAttempt('смена плеера');
      tracker.clear();
      log(player ? 'Плеер найден' : 'Плеер не найден');
      buttonState = adState = lastError = '';
      if (player) observer.observe(player, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ['class', 'disabled', 'aria-disabled', 'hidden', 'inert', 'style']
      });
    }
    const ad = Boolean(player && service.isAd(player));
    const state = ad ? service.adState?.(player) || 'активна' : '';
    if (adState !== state) {
      log(ad ? 'Реклама — ' + state + ', вкладка=' + document.visibilityState : 'Реклама закончилась');
      adState = state;
      buttonState = '';
    }
    setMute(options.mute && ad);
    if (!ad) {
      tracker.exit();
      resetAttempt('реклама закончилась');
      return;
    }
    const button = service.skipButton(player, reportButton);
    const hold = tracker.observe(service.media?.(player), Boolean(button));
    if (hold) {
      // Keep tracking the actual button for manual clicks, even on a new DOM node.
      resetAttempt('ожидание перехода');
      activeButton = button;
      return;
    }
    if (!options.skip) {
      resetAttempt('автопропуск выключен');
      return;
    }
    if (!button) {
      resetAttempt('кнопка недоступна');
      return;
    }
    // Snapshot the video before clicking. Never take a fresh snapshot on retries:
    // the same button can briefly outlive the ad.
    if (button !== activeButton) {
      resetAttempt('кнопка заменена');
      activeButton = button;
      try {
        scheduleFallback(button);
      } catch (error) {
        reportError('подготовка перемотки', error);
      }
    }
    const now = performance.now();
    if (now - lastClick < 1500) return;
    lastClick = now;
    tracker.attempt('click');
    button.click();
    clicks++;
    // Long ads should not displace the initial diagnosis with repeated clicks.
    if (clicks <= 2 || clicks % 20 === 0) {
      log('Отправлен клик №' + clicks + ', вкладка=' + document.visibilityState);
    }
  }

  function start() {
    clearInterval(timer);
    timer = setInterval(scan, 1000);
    scan();
  }

  function logSettings() {
    log('Автопропуск=' + options.skip + ', отключение звука=' + options.mute);
  }

  chrome.storage.local.get({skip: true, mute: true}).then(settings => {
    options = settings;
    log('Запуск v' + chrome.runtime.getManifest().version);
    logSettings();
    chrome.storage.local.onChanged.addListener(changes => {
      if (!changes.skip && !changes.mute) return;
      for (const key of ['skip', 'mute']) {
        if (changes[key]) options[key] = changes[key].newValue ?? true;
      }
      logSettings();
      scan();
    });
    // An ad break can contain several videos without any change to the player class.
    document.addEventListener('playing', event => {
      if (player?.contains(event.target) && service.isAd(player)) scan();
    }, true);
    for (const type of ['emptied', 'loadedmetadata', 'waiting', 'stalled']) {
      document.addEventListener(type, event => {
        if (!tracker.waiting || !player?.contains(event.target) || !(event.target instanceof HTMLVideoElement)) return;
        tracker.trace('событие ' + type + ', readyState=' + event.target.readyState);
        scan();
      }, true);
    }
    document.addEventListener('visibilitychange', () => {
      if (tracker.waiting) {
        tracker.trace('вкладка=' + document.visibilityState);
        scan();
      }
    });
    document.addEventListener('timeupdate', event => tracker.sample(event.target), true);
    document.addEventListener('ended', event => tracker.ended(event.target), true);
    document.addEventListener('click', event => {
      if (event.isTrusted && activeButton?.contains(event.target)) tracker.manualSkip();
    }, true);
    window.addEventListener('pagehide', () => {
      tracker.clear();
      resetAttempt('уход со страницы');
      observer.disconnect();
      player = null;
      clearInterval(timer);
      if (chrome.runtime?.id) setMute(false);
    });
    window.addEventListener('pageshow', start);
    start();
  }).catch(error => reportError('загрузка настроек', error));
})();
