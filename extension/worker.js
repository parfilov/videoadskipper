// Serialize updates from simultaneous tabs, including counter increments.
let pending = Promise.resolve();
function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch(() => false);
  return pending;
}

async function muteTab(id, muted) {
  const {mutedInfo} = await chrome.tabs.get(id);
  if (!mutedInfo || mutedInfo.muted === muted) return;
  // Never unmute a tab muted by the listener or another extension.
  if (!muted && mutedInfo.extensionId !== chrome.runtime.id) return;
  await chrome.tabs.update(id, {muted});
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.tab && message.type === 'mute') {
    enqueue(() => muteTab(sender.tab.id, message.muted)).then(() => reply(true), () => reply(false));
    return true;
  }
  if (message.type === 'outcome' || message.type === 'reset') {
    enqueue(async () => {
      const empty = {skipped: 0, unskippable: 0, savedSeconds: 0};
      if (message.type === 'reset') {
        await chrome.storage.local.set({stats: empty});
        await chrome.storage.local.remove('count');
        return;
      }
      const {stats} = await chrome.storage.local.get({stats: empty});
      if (message.kind === 'skipped') {
        stats.skipped++;
        if (Number.isFinite(message.saved) && message.saved > 0) stats.savedSeconds += message.saved;
      } else if (message.kind === 'unskippable') {
        stats.unskippable++;
      } else {
        return;
      }
      await chrome.storage.local.set({stats});
    }).then(() => reply(true), () => reply(false));
    return true;
  }
});

// Navigation can destroy the content script before pagehide is delivered.
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (change.status === 'loading' && tab.mutedInfo?.extensionId === chrome.runtime.id) {
    enqueue(() => muteTab(id, false));
  }
});

// Session storage survives popup and tab closure, but not a browser restart.
// Keep writes ordered across tabs without delaying mute or counter changes.
let logWrites = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type !== 'log' && message.type !== 'clearLog') return;
  logWrites = logWrites.then(async () => {
    if (message.type === 'clearLog') {
      await chrome.storage.session.remove('log');
      return;
    }
    const {log} = await chrome.storage.session.get({log: []});
    const stamp = new Date(message.time);
    const time = stamp.toTimeString().slice(0, 8) + '.' + String(stamp.getMilliseconds()).padStart(3, '0');
    log.push(time + ' #' + sender.tab.id + ' ' + message.line.slice(0, 600));
    await chrome.storage.session.set({log: log.slice(-200)});
  }).then(() => reply(true), () => reply(false));
  return true;
});
