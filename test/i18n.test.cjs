const assert = require("node:assert/strict");
const test = require("node:test");
const {
  has,
  locales,
  normalizeLocale,
  translate,
  translations,
} = require("../src/renderer/i18n.js");

test("system languages normalize to the three product locales", () => {
  assert.equal(normalizeLocale("zh-CN"), "zh");
  assert.equal(normalizeLocale("ja-JP"), "ja");
  assert.equal(normalizeLocale("en-US"), "en");
  assert.equal(normalizeLocale("fr-FR"), "en");
});

test("all dictionaries contain the same local-import keys", () => {
  const referenceKeys = Object.keys(translations.zh).sort();
  assert.deepEqual(locales, ["zh", "ja", "en"]);
  for (const locale of locales) {
    assert.deepEqual(Object.keys(translations[locale]).sort(), referenceKeys);
    assert.equal(has(locale, "error.COPY_FAILED"), true);
    assert.equal(has(locale, "error.EPUB_UNAVAILABLE_MAS"), true);
    assert.equal(has(locale, "supportedFormatsAppStore"), true);
  }
});

test("translations interpolate values and use locale-specific branding", () => {
  assert.equal(
    translate("ja", "device.connected", { name: "Kindle" }),
    "Kindle 接続済み",
  );
  assert.equal(
    translate("en", "drop.waiting", { book: "Garden.pdf" }),
    "Waiting: Garden.pdf",
  );
  assert.equal(translate("zh", "brandName"), "即读");
  assert.equal(translate("ja", "brandName"), "ReadHop");
  assert.equal(translate("en", "brandName"), "ReadHop");
});

test("the shipped dictionaries contain no account, trial, or purchase copy", () => {
  const source = JSON.stringify(translations).toLowerCase();
  for (const forbidden of [
    "sign in",
    "signin",
    "登录",
    "ログイン",
    "trial",
    "试用",
    "トライアル",
    "purchase",
    "购买",
    "購入",
    "apple",
    "google",
  ]) {
    assert.equal(source.includes(forbidden), false, `found forbidden copy: ${forbidden}`);
  }
});
