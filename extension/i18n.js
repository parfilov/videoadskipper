// Content scripts run in the same isolated world. Cache text used by player observers.
const messages = new Map();
function msg(key, ...values) {
  if (!chrome.runtime?.id) return '';
  if (values.length) return chrome.i18n.getMessage(key, values.map(String));
  if (!messages.has(key)) messages.set(key, chrome.i18n.getMessage(key));
  return messages.get(key);
}
