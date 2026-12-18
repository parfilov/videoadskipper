const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const dir = process.env.EXTENSION_DIR || resolve(__dirname, '../extension');
const read = file => readFileSync(resolve(dir, file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const en = JSON.parse(read('_locales/en/messages.json'));
const ru = JSON.parse(read('_locales/ru/messages.json'));

test('English is the default and Russian has matching translations and placeholders', () => {
  assert.equal(manifest.default_locale, 'en');
  assert.equal(manifest.description, '__MSG_description__');
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ru).sort());
  for (const [key, value] of Object.entries(en)) {
    assert.doesNotMatch(value.message, /[а-яё]/i);
    assert.deepEqual(value.placeholders, ru[key].placeholders, key);
    for (const entry of [value, ru[key]]) {
      assert.ok(entry.message.trim(), key);
      const names = [...entry.message.matchAll(/\$(\w+)\$/g)].map(m => m[1].toLowerCase());
      assert.deepEqual(names.sort(), Object.keys(entry.placeholders ?? {}).sort(), key);
    }
  }
});

test('all popup labels and content script messages are present in the release', () => {
  for (const match of read('popup.html').matchAll(/data-(?:label|title|placeholder|i18n)="(\w+)"/g)) {
    assert.ok(en[match[1]], match[1]);
  }
  for (const file of ['popup.js', ...manifest.content_scripts[0].js]) {
    const source = read(file);
    assert.doesNotMatch(source, /[а-яё]/i);
    for (const match of source.matchAll(/\b(?:msg|text)\('(\w+)'/g)) assert.ok(en[match[1]], match[1]);
  }
});
