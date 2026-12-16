const dropZone = document.querySelector("#drop-zone");
const fileInput = document.querySelector("#file-input");
const fileButton = document.querySelector("#file-button");
const deviceRow = document.querySelector(".device-row");
const deviceLabel = document.querySelector("#device-label");
const dropTitle = document.querySelector("#drop-title");
const dropCopy = document.querySelector("#drop-copy");
const activityCard = document.querySelector("#activity-card");
const activityTitle = document.querySelector("#activity-title");
const activityMessage = document.querySelector("#activity-message");
const ejectButton = document.querySelector("#eject-button");
const quitButton = document.querySelector("#quit-button");
const languageSelect = document.querySelector("#language-select");

const { has, normalizeLocale, translate } = window.JiduI18n;
const LANGUAGE_STORAGE_KEY = "jidu-language";
const busyPhases = new Set(["preparing", "converting", "copying", "verifying"]);

let currentLocale = normalizeLocale(
  window.localStorage.getItem(LANGUAGE_STORAGE_KEY) || navigator.language,
);
let lastState = null;

function t(key, variables) {
  return translate(currentLocale, key, variables);
}

function applyStaticCopy() {
  document.documentElement.lang =
    currentLocale === "zh" ? "zh-CN" : currentLocale;
  document.title = t("brandName");
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", t(element.dataset.i18nAria));
  });
  languageSelect.value = currentLocale;
}

function setLocale(locale, { persist = true, notify = true } = {}) {
  currentLocale = normalizeLocale(locale);
  if (persist) {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, currentLocale);
  }
  applyStaticCopy();
  if (lastState) render(lastState);
  if (notify) void window.jidu.setLocale(currentLocale);
}

function handleFile(file) {
  if (!file || lastState?.busy) return;
  void window.jidu.importFile(file);
  fileInput.value = "";
}

function availableFormats(distribution) {
  if (distribution.channel === "mac-app-store") return t("supportedFormatsAppStore");
  return t(distribution.supportedExtensions.includes("epub") ? "supportedFormats" : "formatsWithoutCalibre");
}

function activityMessageText(activity, distribution) {
  if (activity.code === "UNSUPPORTED_FORMAT") return availableFormats(distribution);
  if (activity.messageKey) {
    return t(activity.messageKey, activity.variables);
  }
  const errorKey = activity.code ? `error.${activity.code}` : null;
  if (errorKey && has(currentLocale, errorKey)) return t(errorKey);
  return activity.message || "";
}

function activityTitleText(activity, fallbackKey) {
  if (activity.titleKey) return t(activity.titleKey, activity.variables);
  return activity.title || t(fallbackKey);
}

function renderActivity(activity, hasDevice, distribution) {
  const phase = activity?.phase || "idle";
  const shouldShow = phase !== "idle";
  activityCard.hidden = !shouldShow;
  activityCard.className = "activity-card";
  ejectButton.hidden = true;
  if (!shouldShow) return;

  if (busyPhases.has(phase)) {
    activityCard.classList.add("busy");
    activityTitle.textContent = t("activity.importing");
  } else if (phase === "ejecting") {
    activityCard.classList.add("busy");
    activityTitle.textContent = t("activity.ejecting");
  } else if (phase === "error") {
    activityCard.classList.add("error");
    activityTitle.textContent = t("activity.error");
  } else if (phase === "waiting") {
    activityCard.classList.add("waiting");
    activityTitle.textContent = activityTitleText(activity, "activity.waiting");
  } else if (phase === "duplicate") {
    activityTitle.textContent = activityTitleText(activity, "activity.duplicate");
  } else if (phase === "ejected") {
    activityTitle.textContent = activityTitleText(activity, "activity.ejected");
  } else if (phase === "ready") {
    activityTitle.textContent = activityTitleText(activity, "activity.ready");
  } else {
    activityTitle.textContent = activityTitleText(activity, "activity.done");
  }

  activityMessage.textContent = activityMessageText(activity, distribution);
  if ((phase === "done" || phase === "duplicate") && hasDevice) {
    ejectButton.hidden = false;
  }
}

function render(state) {
  lastState = state;
  const hasDevice = Boolean(state.device);

  deviceRow.classList.toggle("connected", hasDevice);
  deviceLabel.textContent = hasDevice
    ? t("device.connected", { name: state.device.name })
    : t(state.distribution?.multipleDevices ? "device.multiple" : "device.waiting");

  dropZone.classList.toggle("processing", state.busy);
  dropZone.setAttribute("aria-disabled", String(Boolean(state.busy)));
  dropTitle.textContent = state.busy ? t("drop.processing") : t("dropTitle");
  dropCopy.textContent = state.pendingBook
    ? t("drop.waiting", { book: state.pendingBook })
    : availableFormats(state.distribution);
  fileButton.disabled = Boolean(state.busy);
  fileInput.disabled = Boolean(state.busy);
  fileInput.accept = (state.distribution?.supportedExtensions || [])
    .map((extension) => `.${extension}`)
    .join(",");

  renderActivity(state.activity, hasDevice, state.distribution);
}

for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    if (!lastState?.busy) dropZone.classList.add("dragging");
  });
}

for (const eventName of ["dragleave", "drop"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("dragging");
  });
}

dropZone.addEventListener("drop", (event) => {
  handleFile(event.dataTransfer.files[0]);
});
fileInput.addEventListener("change", () => handleFile(fileInput.files[0]));
fileButton.addEventListener("click", () => fileInput.click());
languageSelect.addEventListener("change", () => setLocale(languageSelect.value));
ejectButton.addEventListener("click", () => window.jidu.eject());
quitButton.addEventListener("click", () => window.jidu.quit());

applyStaticCopy();
void window.jidu.setLocale(currentLocale);
window.jidu.onState(render);
window.jidu.getState().then(render);
document.documentElement.dataset.jiduReady = "true";
