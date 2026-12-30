(function () {
"use strict";
var initialized = false;
var STORAGE_AIM_SEC_KEY = "laserflow_aim_hold_sec_v1";
var aimCountdownTimer = null;
var aimKeepaliveTimer = null;
var aimSecondsLeft = 0;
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
function isBusyStreaming() {
return Boolean(window.GrblDriver && window.GrblDriver.isStreaming());
}
function loadSavedAimSeconds() {
try {
var raw = Number(localStorage.getItem(STORAGE_AIM_SEC_KEY));
if (!isNaN(raw) && raw >= 1 && 300 >= raw) {
return Math.round(raw);
}
} catch (e) {}
return 30;
}
function saveAimSeconds(sec) {
try {
localStorage.setItem(STORAGE_AIM_SEC_KEY, String(sec));
} catch (e) {}
}
function getAimHoldSeconds() {
var inp = document.getElementById("aim-hold-sec");
var raw = inp ? Number(inp.value) : loadSavedAimSeconds();
if (isNaN(raw) || 1 > raw) raw = 1;
if (raw > 300) raw = 300;
var clean = Math.round(raw);
if (inp) inp.value = String(clean);
saveAimSeconds(clean);
return clean;
}
function injectAimTimerField() {
if (document.getElementById("aim-hold-sec")) return;
var aimPowerInp = document.getElementById("aim-power");
if (!aimPowerInp) return;
var formRow = aimPowerInp.closest(".form-row-2");
if (!formRow || !formRow.parentNode) return;
var row = document.createElement("div");
row.className = "field-group";
var lbl = document.createElement("label");
lbl.setAttribute("for", "aim-hold-sec");
lbl.textContent = "ЛУЧ ТАЙМЕР (СЕК)";
var inp = document.createElement("input");
inp.id = "aim-hold-sec";
inp.type = "number";
inp.className = "dark-input";
inp.min = "1";
inp.max = "300";
inp.step = "1";
inp.value = String(loadSavedAimSeconds());
inp.title = "Время удержания луча прицела (1–300 сек)";
inp.addEventListener("wheel", function (e) {
e.preventDefault();
}, { passive: false });
inp.addEventListener("change", function () {
getAimHoldSeconds();
});
row.appendChild(lbl);
row.appendChild(inp);
formRow.parentNode.insertBefore(row, formRow.nextSibling);
}
function preventWheelOnNumberInputs() {
var ids = ["jog-feed", "aim-power", "aim-hold-sec"];
for (var i = 0; ids.length > i; i++) {
var el = document.getElementById(ids.at(i));
if (el) {
el.addEventListener("wheel", function (e) {
e.preventDefault();
}, { passive: false });
}
}
}
function getSafeAimPower() {
var inp = document.getElementById("aim-power");
if (inp) inp.max = "150";
var raw = inp ? Number(inp.value) : 3;
if (isNaN(raw) || 1 > raw) raw = 1;
if (raw > 150) raw = 150;
var clean = Math.round(raw);
if (inp) inp.value = String(clean);
return clean;
}
function clearAimTimers() {
if (aimCountdownTimer) {
clearInterval(aimCountdownTimer);
aimCountdownTimer = null;
}
if (aimKeepaliveTimer) {
clearInterval(aimKeepaliveTimer);
aimKeepaliveTimer = null;
}
aimSecondsLeft = 0;
}
function sendAimPulse(sVal) {
if (!window.GrblDriver || !window.GrblDriver.isConnected() || isBusyStreaming()) {
return Promise.resolve();
}
return window.GrblDriver.sendLine("M3 S" + sVal)
.then(function () { return window.GrblDriver.sendLine("G91"); })
.then(function () { return window.GrblDriver.sendLine("G1 X0 F100"); })
.then(function () { return window.GrblDriver.sendLine("G90"); })
.catch(function () {});
}
function syncZeroIndicator() {
var btn = document.getElementById("btn-set-zero");
if (!btn || !window.LaserState) return;
var isSet = Boolean(window.LaserState.machine.isZeroSet);
btn.classList.toggle("btn-zero-pulse", !isSet);
btn.textContent = isSet
? "✅ Ноль (0, 0) · Перезаписать"
: "📍 Привязать ноль (G92 X0 Y0)";
}
function syncAimButton() {
var btn = document.getElementById("btn-aim-laser");
if (!btn || !window.LaserState) return;
var isOn = Boolean(window.LaserState.machine.aimOn);
btn.classList.toggle("active", isOn);
if (isOn && aimSecondsLeft > 0) {
btn.textContent = "🔥 Луч " + aimSecondsLeft + "с";
} else {
btn.textContent = isOn ? "🔥 Луч ВКЛ" : "🎯 Луч";
}
}
function setJogControlsLocked(locked) {
var ids = [
"btn-set-zero",
"btn-aim-laser",
"jog-x-plus",
"jog-x-minus",
"jog-y-plus",
"jog-y-minus"
];
for (var i = 0; ids.length > i; i++) {
var el = document.getElementById(ids.at(i));
if (el) el.disabled = Boolean(locked);
}
}
function waitMs(ms) {
return new Promise(function (resolve) {
setTimeout(resolve, ms);
});
}
async function setWorkZero(silent) {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
if (!silent) setHint("Подключите станок по USB, чтобы привязать ноль (G92 X0 Y0)");
return false;
}
if (!silent && isBusyStreaming()) {
setHint("Нельзя менять ноль во время выполнения задания");
return false;
}
try {
if (typeof window.GrblDriver.requestImmediateStatus === "function") {
await window.GrblDriver.requestImmediateStatus();
await waitMs(60);
}
await window.GrblDriver.sendCommandAndWait("G92 X0 Y0", 5000);
var machine = window.LaserState.machine;
var curMx = typeof machine.mposX === "number" ? machine.mposX : 0;
var curMy = typeof machine.mposY === "number" ? machine.mposY : 0;
machine.isZeroSet = true;
machine.x = 0;
machine.y = 0;
machine.originMposX = curMx;
machine.originMposY = curMy;
if (window.LaserRecovery && typeof window.LaserRecovery.recordOriginMpos === "function") {
window.LaserRecovery.recordOriginMpos(curMx, curMy);
}
syncZeroIndicator();
updateDroCoords(0, 0);
if (!silent) {
logConsole("[G92] Рабочий ноль (0, 0) записан (MPos: X=" + curMx.toFixed(2) + ", Y=" + curMy.toFixed(2) + ").");
setHint("Рабочий ноль (0, 0) зафиксирован");
}
return true;
} catch (err) {
logConsole("[Ошибка G92]: " + (err.message || err));
return false;
}
}
async function stopAimLaser(reasonText) {
clearAimTimers();
if (window.LaserState && window.LaserState.machine) {
window.LaserState.machine.aimOn = false;
}
syncAimButton();
if (window.GrblDriver && window.GrblDriver.isConnected() && !isBusyStreaming()) {
try {
await window.GrblDriver.sendCommandAndWait("G90", 5000);
await window.GrblDriver.sendCommandAndWait("M5", 5000);
} catch (e) {}
}
if (reasonText) {
logConsole(reasonText);
}
}
async function toggleAimLaser(forceState) {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
setHint("Подключите станок по USB для включения луча прицела");
return;
}
if (isBusyStreaming()) {
setHint("Пульт заблокирован во время резки (используйте 🛑 СТОП)");
return;
}
var nextOn = typeof forceState === "boolean"
? forceState
: !window.LaserState.machine.aimOn;
try {
if (nextOn) {
clearAimTimers();
var sVal = getSafeAimPower();
var holdSec = getAimHoldSeconds();
aimSecondsLeft = holdSec;
window.LaserState.machine.aimOn = true;
syncAimButton();
await sendAimPulse(sVal);
logConsole("[Прицел] Луч включён (M3 S" + sVal + ") на " + holdSec + " сек.");
aimKeepaliveTimer = setInterval(function () {
if (!window.LaserState || !window.LaserState.machine.aimOn) {
clearAimTimers();
return;
}
sendAimPulse(getSafeAimPower());
}, 1000);
aimCountdownTimer = setInterval(function () {
aimSecondsLeft -= 1;
if (0 >= aimSecondsLeft) {
stopAimLaser("[Прицел] Таймер истёк — луч выключен (M5).");
return;
}
syncAimButton();
}, 1000);
} else {
await stopAimLaser("[Прицел] Луч выключен (M5).");
}
} catch (err) {
clearAimTimers();
window.LaserState.machine.aimOn = false;
syncAimButton();
logConsole("[Ошибка прицела]: " + (err.message || err));
}
}
async function sendJog(dx, dy) {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
setHint("Станок не подключён: ручное перемещение недоступно");
return;
}
if (isBusyStreaming()) {
setHint("Ручной пульт заблокирован во время выполнения задания");
return;
}
var stepEl = document.getElementById("jog-step");
var feedEl = document.getElementById("jog-feed");
var step = stepEl ? (Number(stepEl.value) || 10) : 10;
var feed = feedEl ? Math.max(50, Math.min(10000, Number(feedEl.value) || 1500)) : 1500;
var moveX = Math.round(dx * step * 1000) / 1000;
var moveY = Math.round(dy * step * 1000) / 1000;
var parts = new Array("$J=G91");
if (moveX !== 0) parts.push("X" + moveX);
if (moveY !== 0) parts.push("Y" + moveY);
parts.push("F" + feed);
try {
await window.GrblDriver.sendLine(parts.join(" "));
if (window.LaserApp && typeof window.LaserApp.markZeroDirty === "function") {
window.LaserApp.markZeroDirty();
}
} catch (err) {
logConsole("[Ошибка Jog]: " + (err.message || err));
}
}
function playBeep(freq, durationMs) {
try {
var AudioCtx = window.AudioContext || window.webkitAudioContext;
if (!AudioCtx) return;
var ctx = new AudioCtx();
var osc = ctx.createOscillator();
var gain = ctx.createGain();
osc.type = "sine";
osc.frequency.value = freq || 880;
gain.gain.value = 0.12;
osc.connect(gain);
gain.connect(ctx.destination);
osc.start();
setTimeout(function () {
osc.stop();
ctx.close().catch(function () {});
}, durationMs || 140);
} catch (e) {}
}
function runCountdown(labelText) {
clearAimTimers();
if (window.LaserState && window.LaserState.machine) {
window.LaserState.machine.aimOn = false;
syncAimButton();
}
var sel = document.getElementById("start-delay");
var sec = sel ? (parseInt(sel.value, 10) || 0) : 0;
if (0 >= sec) {
playBeep(1100, 180);
return Promise.resolve(true);
}
return new Promise(function (resolve) {
var left = sec;
setHint("⏳ " + labelText + " через " + left + " сек…");
playBeep(760, 120);
var timer = setInterval(function () {
left -= 1;
if (left > 0) {
setHint("⏳ " + labelText + " через " + left + " сек…");
playBeep(760, 120);
} else {
clearInterval(timer);
playBeep(1180, 220);
setHint("▶️ " + labelText + " запущено!");
resolve(true);
}
}, 1000);
});
}
function updateDroCoords(x, y) {
var dx = document.getElementById("dro-x");
var dy = document.getElementById("dro-y");
if (dx) dx.textContent = Number(x || 0).toFixed(2);
if (dy) dy.textContent = Number(y || 0).toFixed(2);
}
function init() {
if (initialized) return;
initialized = true;
injectAimTimerField();
preventWheelOnNumberInputs();
syncZeroIndicator();
syncAimButton();
var bind = function (id, fn) {
var el = document.getElementById(id);
if (el) el.addEventListener("click", fn);
};
bind("btn-set-zero", function () { setWorkZero(false); });
bind("btn-aim-laser", function () { toggleAimLaser(); });
bind("jog-x-plus", function () { sendJog(1, 0); });
bind("jog-x-minus", function () { sendJog(-1, 0); });
bind("jog-y-plus", function () { sendJog(0, 1); });
bind("jog-y-minus", function () { sendJog(0, -1); });
bind("btn-estop", function () {
clearAimTimers();
if (window.LaserState && window.LaserState.machine) {
window.LaserState.machine.aimOn = false;
}
syncAimButton();
});
if (window.GrblDriver) {
window.GrblDriver.on("onStatus", function (st) {
updateDroCoords(st.x, st.y);
setJogControlsLocked(isBusyStreaming());
});
window.GrblDriver.on("onConnection", function (info) {
if (!info || !info.connected) {
clearAimTimers();
}
syncZeroIndicator();
syncAimButton();
setJogControlsLocked(false);
});
}
}
window.LaserJogPanel = {
init: init,
setWorkZero: setWorkZero,
toggleAimLaser: toggleAimLaser,
getSafeAimPower: getSafeAimPower,
runCountdown: runCountdown,
syncZeroIndicator: syncZeroIndicator,
syncAimButton: syncAimButton,
setJogControlsLocked: setJogControlsLocked,
updateDroCoords: updateDroCoords
};
})();
