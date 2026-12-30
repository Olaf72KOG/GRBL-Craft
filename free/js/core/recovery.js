(function () {
"use strict";
var STORAGE_KEY = "laserflow_blackbox_v1";
var saveTimer = null;
var lastKnownX = 0;
var lastKnownY = 0;
var originMposX = null;
var originMposY = null;
var jobInProgress = false;
var returnBtn = null;
var bannerEl = null;
function logConsole(msg) {
if (window.LaserUI && typeof window.LaserUI.appendConsole === "function") {
window.LaserUI.appendConsole(msg);
}
}
function setHint(msg) {
if (window.LaserUI && typeof window.LaserUI.setHint === "function") {
window.LaserUI.setHint(msg);
}
}
function waitMs(ms) {
return new Promise(function (resolve) {
setTimeout(resolve, ms);
});
}
function loadBlackBox() {
try {
var raw = localStorage.getItem(STORAGE_KEY);
if (!raw) return null;
return JSON.parse(raw);
} catch (e) {
return null;
}
}
function saveBlackBoxNow() {
var st = window.LaserState;
if (!st) return;
var payload = {
savedAt: Date.now(),
jobInProgress: jobInProgress,
lastX: Math.round(lastKnownX * 1000) / 1000,
lastY: Math.round(lastKnownY * 1000) / 1000,
originMposX: typeof originMposX === "number" ? Math.round(originMposX * 1000) / 1000 : null,
originMposY: typeof originMposY === "number" ? Math.round(originMposY * 1000) / 1000 : null,
stockWidth: st.stockWidth,
stockHeight: st.stockHeight,
marginX: st.marginX,
marginY: st.marginY,
layers: st.layers,
parts: st.parts
};
try {
localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
} catch (e) {}
syncReturnButtonTooltip();
}
function scheduleSaveBlackBox() {
if (saveTimer) return;
saveTimer = setTimeout(function () {
saveTimer = null;
saveBlackBoxNow();
}, 250);
}
function recordOriginMpos(mx, my) {
if (typeof mx === "number" && !isNaN(mx)) originMposX = mx;
if (typeof my === "number" && !isNaN(my)) originMposY = my;
lastKnownX = 0;
lastKnownY = 0;
saveBlackBoxNow();
}
function clearInterruptedFlag() {
jobInProgress = false;
saveBlackBoxNow();
}
function syncReturnButtonTooltip() {
if (!returnBtn) return;
var hasMpos = typeof originMposX === "number" && typeof originMposY === "number";
if (hasMpos) {
returnBtn.title = "Вернуть головку в записанный ноль (MPos: X=" +
originMposX.toFixed(2) + ", Y=" + originMposY.toFixed(2) + " мм)";
} else {
returnBtn.title = "Вернуть лазерную голову в исходный ноль (0, 0)";
}
}
function injectReturnButton() {
var btnFrame = document.getElementById("btn-frame");
if (!btnFrame || !btnFrame.parentNode) return;
if (document.getElementById("btn-return-zero")) return;
returnBtn = document.createElement("button");
returnBtn.id = "btn-return-zero";
returnBtn.type = "button";
returnBtn.className = "tool-btn";
returnBtn.style.borderColor = "rgba(245, 158, 11, 0.55)";
returnBtn.style.color = "#fcd34d";
returnBtn.textContent = "↩ В ноль (0,0)";
returnBtn.addEventListener("click", returnToOriginZero);
btnFrame.parentNode.insertBefore(returnBtn, btnFrame);
syncReturnButtonTooltip();
}
function dismissBanner() {
if (bannerEl && bannerEl.parentNode) {
bannerEl.parentNode.removeChild(bannerEl);
bannerEl = null;
}
}
function showCrashRecoveryBanner(box) {
var centerArea = document.querySelector(".center-area");
var editorTabs = document.getElementById("editor-tabs");
if (!centerArea || !editorTabs) return;
dismissBanner();
bannerEl = document.createElement("div");
bannerEl.style.display = "flex";
bannerEl.style.alignItems = "center";
bannerEl.style.justifyContent = "space-between";
bannerEl.style.gap = "8px";
bannerEl.style.padding = "5px 10px";
bannerEl.style.backgroundColor = "rgba(245, 158, 11, 0.16)";
bannerEl.style.borderBottom = "1px solid rgba(245, 158, 11, 0.5)";
bannerEl.style.fontSize = "12px";
bannerEl.style.color = "#fde68a";
var infoSpan = document.createElement("span");
var dt = new Date(box.savedAt || Date.now()).toLocaleTimeString().slice(0, 5);
infoSpan.textContent = "⚡ Обнаружена прерванная работа (" + dt +
"). Восстановить раскладку?";
var btnGroup = document.createElement("div");
btnGroup.style.display = "flex";
btnGroup.style.gap = "6px";
var btnRestore = document.createElement("button");
btnRestore.type = "button";
btnRestore.className = "mini-btn mini-btn-primary";
btnRestore.textContent = "Восстановить детали";
btnRestore.addEventListener("click", function () {
restoreLayoutFromBlackBox(box);
dismissBanner();
});
var btnIgnore = document.createElement("button");
btnIgnore.type = "button";
btnIgnore.className = "mini-btn";
btnIgnore.textContent = "Скрыть";
btnIgnore.addEventListener("click", function () {
clearInterruptedFlag();
dismissBanner();
});
btnGroup.appendChild(btnRestore);
btnGroup.appendChild(btnIgnore);
bannerEl.appendChild(infoSpan);
bannerEl.appendChild(btnGroup);
centerArea.insertBefore(bannerEl, editorTabs.nextSibling);
}
function restoreLayoutFromBlackBox(box) {
var st = window.LaserState;
var app = window.LaserApp;
if (!st || !app || !box) return;
app.pushHistory();
if (Array.isArray(box.layers) && box.layers.length > 0) {
st.layers = box.layers;
st.activeLayerId = box.layers[0].id;
app.saveLayers();
}
if (Array.isArray(box.parts)) {
st.parts = box.parts;
}
st.selectedPartIds = [];
st.selectedContourRefs = [];
app.setStockAndMargins(box.stockWidth, box.stockHeight, box.marginX, box.marginY);
if (window.LaserCanvas && typeof window.LaserCanvas.zoomToFit === "function") {
window.LaserCanvas.zoomToFit();
}
setHint("Раскладка восстановлена. Подключите станок и нажмите «↩ В ноль (0,0)»");
logConsole("[Восстановление] Детали и слои из резервной копии загружены.");
}
async function returnToOriginZero() {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
setHint("Сначала подключите станок по USB, чтобы вернуться в ноль");
return;
}
if (window.GrblDriver.isStreaming()) {
setHint("Нельзя выполнить возврат во время активной резки");
return;
}
var st = window.LaserState;
var machine = st ? st.machine : null;
var box = loadBlackBox();
try {
if (typeof window.GrblDriver.requestImmediateStatus === "function") {
await window.GrblDriver.requestImmediateStatus();
await waitMs(70);
}
var machineStatus = machine ? String(machine.status || "") : "";
if (machineStatus.indexOf("Alarm") === 0) {
logConsole("[Возврат в ноль] Снятие блокировки контроллера ($X)…");
await window.GrblDriver.sendCommandAndWait("$X", 5000);
await waitMs(40);
}
await window.GrblDriver.sendCommandAndWait("M5", 5000);
var targetMx = typeof originMposX === "number"
? originMposX
: (box && typeof box.originMposX === "number" ? box.originMposX : null);
var targetMy = typeof originMposY === "number"
? originMposY
: (box && typeof box.originMposY === "number" ? box.originMposY : null);
if (typeof targetMx === "number" && typeof targetMy === "number") {
var tx = Math.round(targetMx * 1000) / 1000;
var ty = Math.round(targetMy * 1000) / 1000;
logConsole("[Возврат в ноль] Точный возврат по аппаратным координатам G53 G0 X" + tx + " Y" + ty + "…");
await window.GrblDriver.sendCommandAndWait("G90", 5000);
await window.GrblDriver.sendCommandAndWait("G53 G0 X" + tx + " Y" + ty, 30000);
await window.GrblDriver.sendCommandAndWait("G92 X0 Y0", 5000);
} else {
logConsole("[Возврат в ноль] Возврат по рабочим координатам G90 G0 X0 Y0…");
await window.GrblDriver.sendCommandAndWait("G90", 5000);
await window.GrblDriver.sendCommandAndWait("G0 X0 Y0", 30000);
}
lastKnownX = 0;
lastKnownY = 0;
jobInProgress = false;
if (machine) {
machine.x = 0;
machine.y = 0;
machine.isZeroSet = true;
}
if (window.LaserJogPanel) {
window.LaserJogPanel.syncZeroIndicator();
window.LaserJogPanel.updateDroCoords(0, 0);
}
saveBlackBoxNow();
dismissBanner();
setHint("✅ Головка возвращена строго в записанный ноль (0, 0)");
logConsole("[Возврат в ноль] Головка точно в исходной точке (0, 0).");
} catch (err) {
logConsole("[Ошибка возврата в ноль]: " + (err.message || err));
setHint("Ошибка при возврате в ноль");
}
}
function bindEvents() {
var btnStart = document.getElementById("btn-cut-start");
if (btnStart) {
btnStart.addEventListener("click", function () {
jobInProgress = true;
saveBlackBoxNow();
});
}
var btnStop = document.getElementById("btn-estop");
if (btnStop) {
btnStop.addEventListener("click", function () {
jobInProgress = false;
saveBlackBoxNow();
});
}
if (window.GrblDriver) {
window.GrblDriver.on("onStatus", function (st) {
if (!window.GrblDriver.isConnected()) return;
var sx = Number(st.x);
var sy = Number(st.y);
if (!isNaN(sx) && !isNaN(sy)) {
var isRun = st.status === "Run" || st.status === "Jog" || window.GrblDriver.isStreaming();
if (isRun) {
lastKnownX = sx;
lastKnownY = sy;
if (window.GrblDriver.isStreaming()) {
jobInProgress = true;
}
scheduleSaveBlackBox();
}
}
});
window.GrblDriver.on("onLine", function (line) {
if (line === "M2" && jobInProgress) {
jobInProgress = false;
lastKnownX = 0;
lastKnownY = 0;
saveBlackBoxNow();
}
});
}
}
function init() {
injectReturnButton();
bindEvents();
var box = loadBlackBox();
if (box) {
if (typeof box.lastX === "number") lastKnownX = box.lastX;
if (typeof box.lastY === "number") lastKnownY = box.lastY;
if (typeof box.originMposX === "number") originMposX = box.originMposX;
if (typeof box.originMposY === "number") originMposY = box.originMposY;
syncReturnButtonTooltip();
if (box.jobInProgress && Array.isArray(box.parts) && box.parts.length > 0) {
showCrashRecoveryBanner(box);
}
}
}
var initialized = false;
function safeInit() {
if (initialized) return;
initialized = true;
init();
}
if (document.readyState === "loading") {
document.addEventListener("DOMContentLoaded", safeInit);
} else {
safeInit();
}
window.LaserRecovery = {
init: safeInit,
recordOriginMpos: recordOriginMpos,
returnToOriginZero: returnToOriginZero
};
})();
