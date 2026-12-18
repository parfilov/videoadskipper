const text = key => chrome.i18n.getMessage(key);
const locale = text('language');
document.documentElement.lang = locale;
for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = text(el.dataset.i18n);
for (const el of document.querySelectorAll('[data-title]')) el.title = text(el.dataset.title);
for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', text(el.dataset.label));
for (const el of document.querySelectorAll('[data-placeholder]')) el.placeholder = text(el.dataset.placeholder);

const counter = document.querySelector('#count');
function formatTime(seconds) {
  const total = Math.round(seconds);
  if (!total) return (seconds > 0 ? '< 1 ' : '0 ') + text('seconds');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return [
    hours && hours + ' ' + text('hours'),
    minutes && minutes + ' ' + text('minutes'),
    total % 60 && total % 60 + ' ' + text('seconds')
  ]
    .filter(Boolean).join(' ');
}

async function render() {
  const values = await chrome.storage.local.get({skip: true, mute: true, stats: {}});
  const {skipped = 0, unskippable = 0, savedSeconds = 0} = values.stats;
  counter.textContent = skipped.toLocaleString(locale);
  document.querySelector('#unskippable').textContent = unskippable.toLocaleString(locale);
  document.querySelector('#saved').textContent = formatTime(savedSeconds);
  for (const input of document.querySelectorAll('input')) {
    input.checked = values[input.id];
    input.disabled = false;
  }
}
document.addEventListener('change', ({target}) => {
  chrome.storage.local.set({[target.id]: target.checked});
});
document.querySelector('#reset').onclick = () => chrome.runtime.sendMessage({type: 'reset'});
chrome.storage.local.onChanged.addListener(render);
render();

const version = chrome.runtime.getManifest().version;
document.querySelector('#version').textContent = 'v' + version;
const box = document.querySelector('textarea');
const copy = document.querySelector('#copy');
const clear = document.querySelector('#clear');
const feedback = document.querySelector('[role=status]');

function renderLog(lines) {
  const follow = box.scrollHeight - box.clientHeight - box.scrollTop < 10;
  box.value = lines.length ? ['Video Ad Skipper v' + version, ...lines].join('\n') : '';
  if (follow) box.scrollTop = box.scrollHeight;
  document.querySelector('#size').textContent = lines.length;
  copy.disabled = clear.disabled = lines.length === 0;
}
document.querySelector('details').ontoggle = () => { box.scrollTop = box.scrollHeight; };
chrome.storage.session.onChanged.addListener(changes => {
  if (changes.log) renderLog(changes.log.newValue ?? []);
});
chrome.storage.session.get({log: []}).then(({log}) => renderLog(log));

copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(box.value);
    feedback.textContent = text('copied');
  } catch {
    box.select();
    feedback.textContent = text('copyHint');
  }
};
clear.onclick = async () => {
  const ok = await chrome.runtime.sendMessage({type: 'clearLog'});
  feedback.textContent = ok ? text('cleared') : text('clearFailed');
};
