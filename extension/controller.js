(() => {
  const service = globalThis.videoService;
  let options, player, timer, sentMute = false;
  let activeButton, fallbackTimer, lastClick = -Infinity, clicks = 0;
  let adState = '', buttonState = '', lastError = '';
  const tracker = new AdTracker((kind, saved, method) => {
    const summary = kind === 'skipped'
      ? msg('confirmed', method === 'seek' ? msg('seek') : msg('click'), saved.toFixed(2))
      : msg('noSkip');
    log(summary);
    chrome.runtime.sendMessage({type: 'outcome', kind, saved}).then(ok => {
      if (!ok) log(msg('statsFailed'));
    }).catch(error => reportError(msg('saveStats'), error));
  }, log);
  const observer = new MutationObserver(records => {
    // Ignore frequent inline updates to unrelated elements such as the progress bar.
    if (records.some(r => r.attributeName !== 'style' || service.isSkipStyleTarget?.(r.target))) scan();
  });

  function log(line) {
    if (!chrome.runtime?.id) return;
    console.debug('[Video Ad Skipper]', line);
    chrome.runtime.sendMessage({type: 'log', line, time: Date.now()}).then(ok => {
      if (!ok) console.warn('[Video Ad Skipper]', msg('logFailed'));
    }).catch(() => {});
  }

  function reportError(stage, error) {
    // Error messages and stack traces can contain page URLs.
    const message = msg('errorStage', stage, error.name);
    if (lastError !== message) {
      log(message);
      console.warn('[Video Ad Skipper]', stage, error);
      lastError = message;
    }
  }

  function reportButton(state) {
    if (state !== buttonState) log(msg('buttonStatus', state));
    buttonState = state;
  }

  function resetAttempt(reason) {
    if (fallbackTimer != null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
      log(msg('seekCanceled', reason));
    }
    activeButton = null;
    lastClick = -Infinity;
    clicks = 0;
  }

  function setMute(muted) {
    if (muted === sentMute) return;
    sentMute = muted;
    const action = muted ? msg('muteTab') : msg('restoreSound');
    chrome.runtime.sendMessage({type: 'mute', muted}).then(ok => {
      if (!ok && sentMute === muted) sentMute = !muted;
      log(msg(ok ? 'requestOk' : 'requestFailed', action));
    }).catch(error => {
      sentMute = !muted;
      reportError(action, error);
    });
  }

  function scheduleFallback(button) {
    const fallback = service.prepareFallback?.(player, button, log, (video, position) => {
      tracker.attempt('seek', video, position);
      log(msg('waitConfirmation', document.visibilityState));
    });
    if (!fallback) return;
    const start = performance.now();
    let retries = 0;
    function verify() {
      fallbackTimer = null;
      if (!chrome.runtime?.id) return;
      try {
        log(msg('rechecking', Math.round(performance.now() - start)));
        if (!options.skip) return log(msg('seekCanceled', msg('skipOff')));
        if (service.player() !== player) return log(msg('seekCanceled', msg('playerReplaced')));
        if (!service.isAd(player)) return log(msg('seekCanceled', msg('adOver')));
        if (service.skipButton(player, reportButton) !== button) {
          return log(msg('seekCanceled', msg('buttonChanged')));
        }
        // Background playback may not advance its media clock within 100 ms.
        // Keep the original snapshot and revalidate every guard on each retry.
        if (fallback() === 'waiting') {
          if (retries++ < 2) fallbackTimer = setTimeout(verify, 250);
          else log(msg('seekCanceled', msg('notAdvanced')));
        }
      } catch (error) {
        reportError(msg('seek'), error);
      }
    }
    fallbackTimer = setTimeout(verify, 100);
  }

  function scan() {
    try {
      checkPlayer();
    } catch (error) {
      reportError(msg('checkPlayer'), error);
    }
  }

  function checkPlayer() {
    if (!chrome.runtime?.id) {
      clearTimeout(fallbackTimer);
      observer.disconnect();
      clearInterval(timer);
      return;
    }
    const next = service.player();
    if (next !== player) {
      observer.disconnect();
      player = next;
      resetAttempt(msg('changePlayer'));
      tracker.clear();
      log(player ? msg('playerFound') : msg('playerMissing'));
      buttonState = adState = lastError = '';
      if (player) observer.observe(player, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ['class', 'disabled', 'aria-disabled', 'hidden', 'inert', 'style']
      });
    }
    const ad = Boolean(player && service.isAd(player));
    const state = ad ? service.adState?.(player) || msg('active') : '';
    if (adState !== state) {
      log(ad ? msg('adState', state, document.visibilityState) : msg('adEnded'));
      adState = state;
      buttonState = '';
    }
    setMute(options.mute && ad);
    if (!ad) {
      tracker.exit();
      resetAttempt(msg('adOver'));
      return;
    }
    const button = service.skipButton(player, reportButton);
    const hold = tracker.observe(service.media?.(player), Boolean(button));
    if (hold) {
      // Keep tracking the actual button for manual clicks, even on a new DOM node.
      resetAttempt(msg('waitTransition'));
      activeButton = button;
      return;
    }
    if (!options.skip) {
      resetAttempt(msg('skipOff'));
      return;
    }
    if (!button) {
      resetAttempt(msg('buttonUnavailable'));
      return;
    }
    // Snapshot the video before clicking. Never take a fresh snapshot on retries:
    // the same button can briefly outlive the ad.
    if (button !== activeButton) {
      resetAttempt(msg('buttonReplaced'));
      activeButton = button;
      try {
        scheduleFallback(button);
      } catch (error) {
        reportError(msg('prepareSeek'), error);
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
      log(msg('sentClick', clicks, document.visibilityState));
    }
  }

  function start() {
    clearInterval(timer);
    timer = setInterval(scan, 1000);
    scan();
  }

  function logSettings() {
    log(msg('settings', options.skip, options.mute));
  }

  chrome.storage.local.get({skip: true, mute: true}).then(settings => {
    options = settings;
    log(msg('startup', chrome.runtime.getManifest().version));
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
        tracker.trace(msg('mediaEvent', type, event.target.readyState));
        scan();
      }, true);
    }
    document.addEventListener('visibilitychange', () => {
      if (tracker.waiting) {
        tracker.trace(msg('tabVisibility', document.visibilityState));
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
      resetAttempt(msg('leaving'));
      observer.disconnect();
      player = null;
      clearInterval(timer);
      if (chrome.runtime?.id) setMute(false);
    });
    window.addEventListener('pageshow', start);
    start();
  }).catch(error => reportError(msg('loadSettings'), error));
})();
