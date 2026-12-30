(function () {
"use strict";
var activeBottomTab = "console";
var customStockMode = false;
var customMarginMode = false;
var highlightTimer = null;
function byId(id) {
return document.getElementById(id);
}
function escapeHtml(str) {
return String(str || "")
.replace(/&/g, "&amp;")
.replace(/</g, "&lt;")
.replace(/>/g, "&gt;")
.replace(/"/g, "&quot;");
}
function setHint(text) {
var el = byId("status-hint");
if (el) el.textContent = text;
}
function appendConsole(text) {
var out = byId("console-output");
if (!out) return;
out.textContent += "\n" + text;
if (out.textContent.length > 24000) {
out.textContent = out.textContent.slice(-18000);
}
out.scrollTop = out.scrollHeight;
}
function appendLog(text) {
var out = byId("log-output");
if (!out) return;
var now = new Date();
var ts = now.toTimeString().slice(0, 8);
out.textContent += "\n[" + ts + "] " + text;
out.scrollTop = out.scrollHeight;
}
function getControllerLabel() {
var m = window.LaserState && window.LaserState.machine ? window.LaserState.machine : null;
if (m && m.controllerName) return m.controllerName;
return "GRBL";
}
function updateStatusPillDisplay(statusWord) {
var pill = byId("serial-status-pill");
var txt = byId("serial-status-text");
if (!pill || !txt) return;
var connected = Boolean(window.GrblDriver && window.GrblDriver.isConnected());
if (!connected) {
pill.classList.remove("connected", "alarm");
pill.classList.add("disconnected");
pill.style.cursor = "default";
pill.title = "Состояние подключения к контроллеру";
txt.textContent = "Контроллер: Отключён";
return;
}
var m = window.LaserState ? window.LaserState.machine : null;
var label = getControllerLabel();
var stateText = statusWord || (m && m.status ? m.status : "Подключён");
var isAlarm = String(stateText).indexOf("Alarm") === 0;
var verNote = m && m.controllerVersion ? (" (" + m.controllerVersion + ")") : "";
pill.classList.remove("disconnected");
pill.classList.add("connected");
pill.classList.toggle("alarm", isAlarm);
pill.style.cursor = isAlarm ? "pointer" : "default";
pill.title = isAlarm
? "Контроллер в блокировке Alarm" + verNote + " — нажмите, чтобы разблокировать ($X)"
: "Подключён " + label + verNote;
txt.textContent = label + ": " + stateText + (isAlarm ? " ($X)" : "");
}
function triggerLayerHighlight(layerId, layerName) {
var st = window.LaserState;
if (!st || !layerId) return;
if (highlightTimer) {
clearInterval(highlightTimer);
highlightTimer = null;
}
var step = 0;
var maxSteps = 6;
st.highlightLayerId = layerId;
if (window.LaserCanvas && typeof window.LaserCanvas.render === "function") {
window.LaserCanvas.render();
}
setHint("✨ Подсветка слоя «" + (layerName || layerId) + "»");
highlightTimer = setInterval(function () {
step++;
if (!window.LaserState || step >= maxSteps) {
clearInterval(highlightTimer);
highlightTimer = null;
if (window.LaserState && window.LaserState.highlightLayerId === layerId) {
window.LaserState.highlightLayerId = null;
if (window.LaserCanvas && typeof window.LaserCanvas.render === "function") {
window.LaserCanvas.render();
}
}
return;
}
window.LaserState.highlightLayerId = (step % 2 === 0) ? layerId : null;
if (window.LaserCanvas && typeof window.LaserCanvas.render === "function") {
window.LaserCanvas.render();
}
}, 330);
}
function syncStockControls() {
var st = window.LaserState;
if (!st) return;
var stockSel = byId("stock-select");
var customStockWrap = byId("custom-stock-inputs");
var wInp = byId("stock-width-input");
var hInp = byId("stock-height-input");
if (wInp && document.activeElement !== wInp) wInp.value = String(st.stockWidth);
if (hInp && document.activeElement !== hInp) hInp.value = String(st.stockHeight);
var stockKey = st.stockWidth + "x" + st.stockHeight;
var presets = ["300x200", "380x380", "297x210"];
if (presets.indexOf(stockKey) === -1) {
customStockMode = true;
}
if (stockSel) {
if (customStockMode) {
stockSel.value = "custom";
if (customStockWrap) customStockWrap.style.display = "inline-flex";
} else {
stockSel.value = stockKey;
if (customStockWrap) customStockWrap.style.display = "none";
}
}
var marginSel = byId("margin-select");
var customMarginWrap = byId("custom-margin-inputs");
var mxInp = byId("margin-x-input");
var myInp = byId("margin-y-input");
if (mxInp && document.activeElement !== mxInp) mxInp.value = String(st.marginX);
if (myInp && document.activeElement !== myInp) myInp.value = String(st.marginY);
var marginKey = st.marginX + "x" + st.marginY;
var marginPresets = ["0x0", "3x3", "5x5", "10x10"];
if (marginPresets.indexOf(marginKey) === -1) {
customMarginMode = true;
}
if (marginSel) {
if (customMarginMode) {
marginSel.value = "custom";
if (customMarginWrap) customMarginWrap.style.display = "inline-flex";
} else {
marginSel.value = marginKey;
if (customMarginWrap) customMarginWrap.style.display = "none";
}
}
var laserModeSel = byId("laser-mode-select");
if (laserModeSel) {
laserModeSel.value = st.laserMode === "M4" ? "M4" : "M3";
}
var statusMachine = byId("status-machine");
if (statusMachine) {
statusMachine.textContent = "Поле станка: " + st.machineWidth + " × " + st.machineHeight + " мм";
}
var statusStock = byId("status-stock");
if (statusStock) {
statusStock.textContent = "Заготовка: " + st.stockWidth + " × " + st.stockHeight +
" мм (отступ " + st.marginX + " × " + st.marginY + " мм)";
}
}
function refreshLayerPalette() {
var wrap = byId("layer-swatches");
var st = window.LaserState;
if (!wrap || !st) return;
var html = "";
for (var i = 0; st.layers.length > i; i++) {
var l = st.layers.at(i);
var numStr = (10 > (i + 1) ? "0" : "") + (i + 1);
var isActive = l.id === st.activeLayerId;
var cls = "layer-swatch" + (isActive ? " active" : "");
var opStyle = l.enabled ? "" : "opacity: 0.48;";
html += '<button type="button" class="' + cls + '" data-layer-id="' + escapeHtml(l.id) +
'" data-layer-name="' + escapeHtml(l.name) +
'" style="--swatch-color: ' + escapeHtml(l.color) + ";" + opStyle +
'" title="ЛКМ — назначить слой «' + escapeHtml(l.name) + '» | Alt+ПКМ — подсветить на 2 с | ПКМ — удалить">' +
numStr + " " + escapeHtml(l.name) + "</button>";
}
wrap.innerHTML = html;
var btns = wrap.querySelectorAll(".layer-swatch");
for (var j = 0; btns.length > j; j++) {
btns.item(j).addEventListener("click", function () {
var lid = this.getAttribute("data-layer-id");
if (window.LaserApp && lid) {
window.LaserApp.assignLayerToSelection(lid);
}
});
btns.item(j).addEventListener("contextmenu", function (e) {
e.preventDefault();
var lid = this.getAttribute("data-layer-id");
var lname = this.getAttribute("data-layer-name") || lid;
if (!lid) return;
if (e.altKey) {
triggerLayerHighlight(lid, lname);
return;
}
if (!window.LaserApp) return;
if (1 >= window.LaserState.layers.length) {
setHint("Нельзя удалить последний оставшийся слой");
return;
}
if (confirm("Удалить слой «" + lname + "»?")) {
window.LaserApp.removeLayer(lid);
setHint("Слой «" + lname + "» удалён");
}
});
}
}
function refreshPartsList() {
var container = byId("parts-list-container");
var badge = byId("parts-count-badge");
var st = window.LaserState;
if (!container || !st) return;
if (badge) badge.textContent = String(st.parts.length);
if (st.parts.length === 0) {
container.innerHTML = '<div class="empty-hint">Нажмите «➕ Добавить .dxf», чтобы загрузить детали на заготовку</div>';
return;
}
var html = "";
for (var i = 0; st.parts.length > i; i++) {
var p = st.parts.at(i);
var isSel = st.selectedPartIds.indexOf(p.id) >= 0;
var cCount = (p.contours || new Array()).length;
var borderCol = isSel ? "#38bdf8" : "#334155";
var bgCol = isSel ? "rgba(56, 189, 248, 0.14)" : "#0f172a";
var op = p.enabled ? "1" : "0.5";
html += '<div class="part-item-row" data-part-id="' + escapeHtml(p.id) + '" style="' +
'display:flex;align-items:center;gap:6px;padding:5px 7px;border-radius:4px;' +
'border:1px solid ' + borderCol + ';background:' + bgCol + ';opacity:' + op + ';cursor:pointer;">' +
'<input type="checkbox" class="part-enable-chk" data-part-id="' + escapeHtml(p.id) + '" ' +
(p.enabled ? "checked" : "") + ' title="Включить/выключить деталь в раскрое">' +
'<div style="flex:1;min-width:0;">' +
'<div style="font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
escapeHtml(p.name) + "</div>" +
'<div style="font-size:10.5px;color:#94a3b8;font-family:Consolas,monospace;">' +
Math.round(p.baseWidth) + "×" + Math.round(p.baseHeight) + " мм · конт: " + cCount +
"</div></div></div>";
}
container.innerHTML = html;
var chks = container.querySelectorAll(".part-enable-chk");
for (var c = 0; chks.length > c; c++) {
chks.item(c).addEventListener("click", function (e) {
e.stopPropagation();
var pid = this.getAttribute("data-part-id");
var part = st.parts.find(function (item) { return item.id === pid; });
if (part && window.LaserApp) {
window.LaserApp.pushHistory();
part.enabled = this.checked;
window.LaserApp.markZeroDirty();
window.LaserApp.notifyViews();
}
});
}
var rows = container.querySelectorAll(".part-item-row");
for (var r = 0; rows.length > r; r++) {
rows.item(r).addEventListener("click", function (e) {
var pid = this.getAttribute("data-part-id");
if (!window.LaserApp || !pid) return;
if (e.ctrlKey || e.metaKey || e.shiftKey) {
window.LaserApp.togglePartSelection(pid);
} else {
window.LaserApp.selectPart(pid);
}
});
}
}
function refreshAll() {
syncStockControls();
refreshLayerPalette();
refreshPartsList();
}
function switchBottomTab(tabName) {
activeBottomTab = tabName;
var bottomPanel = byId("bottom-panel");
if (bottomPanel && bottomPanel.classList.contains("collapsed")) {
bottomPanel.classList.remove("collapsed");
var pin = byId("toggle-bottom");
if (pin) pin.textContent = "▼";
}
var tabs = document.querySelectorAll(".bottom-tab");
for (var i = 0; tabs.length > i; i++) {
var t = tabs.item(i).getAttribute("data-tab");
tabs.item(i).classList.toggle("active", t === tabName);
}
var paneConsole = byId("tab-pane-console");
var paneGcode = byId("gcode-output");
var paneLog = byId("log-output");
if (paneConsole) paneConsole.style.display = tabName === "console" ? "flex" : "none";
if (paneGcode) paneGcode.style.display = tabName === "gcode" ? "block" : "none";
if (paneLog) paneLog.style.display = tabName === "log" ? "block" : "none";
}
function bindStockAndMargins() {
var stockSel = byId("stock-select");
var customStockWrap = byId("custom-stock-inputs");
var wInp = byId("stock-width-input");
var hInp = byId("stock-height-input");
var applyCustomStock = function () {
if (!window.LaserApp) return;
customStockMode = true;
var w = wInp ? Number(wInp.value) : 380;
var h = hInp ? Number(hInp.value) : 380;
window.LaserApp.setStockAndMargins(w, h, undefined, undefined);
if (window.LaserCanvas && typeof window.LaserCanvas.zoomToFit === "function") {
window.LaserCanvas.zoomToFit();
}
};
if (stockSel) {
stockSel.addEventListener("change", function () {
if (this.value === "custom") {
customStockMode = true;
if (customStockWrap) customStockWrap.style.display = "inline-flex";
if (wInp) {
wInp.focus();
wInp.select();
}
} else {
customStockMode = false;
if (customStockWrap) customStockWrap.style.display = "none";
var parts = this.value.split("x").map(Number);
if (window.LaserApp && parts.length === 2) {
window.LaserApp.setStockAndMargins(parts.at(0), parts.at(1), undefined, undefined);
if (window.LaserCanvas && typeof window.LaserCanvas.zoomToFit === "function") {
window.LaserCanvas.zoomToFit();
}
}
}
});
}
if (wInp) wInp.addEventListener("change", applyCustomStock);
if (hInp) hInp.addEventListener("change", applyCustomStock);
var marginSel = byId("margin-select");
var customMarginWrap = byId("custom-margin-inputs");
var mxInp = byId("margin-x-input");
var myInp = byId("margin-y-input");
var applyCustomMargin = function () {
if (!window.LaserApp) return;
customMarginMode = true;
var mx = mxInp ? Number(mxInp.value) : 3;
var my = myInp ? Number(myInp.value) : 3;
window.LaserApp.setStockAndMargins(undefined, undefined, mx, my);
};
if (marginSel) {
marginSel.addEventListener("change", function () {
if (this.value === "custom") {
customMarginMode = true;
if (customMarginWrap) customMarginWrap.style.display = "inline-flex";
if (mxInp) {
mxInp.focus();
mxInp.select();
}
} else {
customMarginMode = false;
if (customMarginWrap) customMarginWrap.style.display = "none";
var parts = this.value.split("x").map(Number);
if (window.LaserApp && parts.length === 2) {
window.LaserApp.setStockAndMargins(undefined, undefined, parts.at(0), parts.at(1));
}
}
});
}
if (mxInp) mxInp.addEventListener("change", applyCustomMargin);
if (myInp) myInp.addEventListener("change", applyCustomMargin);
var laserModeSel = byId("laser-mode-select");
if (laserModeSel) {
laserModeSel.addEventListener("change", function () {
if (window.LaserApp) {
window.LaserApp.setLaserMode(this.value);
setHint("Режим лазера в G-code: " + this.value);
}
});
}
var numIds = ["stock-width-input", "stock-height-input", "margin-x-input", "margin-y-input"];
for (var i = 0; numIds.length > i; i++) {
var el = byId(numIds.at(i));
if (el) {
el.addEventListener("wheel", function (e) { e.preventDefault(); }, { passive: false });
}
}
}
function bindPanelsAndMenus() {
var leftPanel = byId("panel-left");
var toggleLeft = byId("toggle-left");
var tabLeft = byId("tab-left");
if (toggleLeft && leftPanel) {
toggleLeft.addEventListener("click", function () { leftPanel.classList.add("collapsed"); });
}
if (tabLeft && leftPanel) {
tabLeft.addEventListener("click", function () { leftPanel.classList.remove("collapsed"); });
}
var rightPanel = byId("panel-right");
var toggleRight = byId("toggle-right");
var tabRight = byId("tab-right");
if (toggleRight && rightPanel) {
toggleRight.addEventListener("click", function () { rightPanel.classList.add("collapsed"); });
}
if (tabRight && rightPanel) {
tabRight.addEventListener("click", function () { rightPanel.classList.remove("collapsed"); });
}
var bottomPanel = byId("bottom-panel");
var toggleBottom = byId("toggle-bottom");
if (toggleBottom && bottomPanel) {
toggleBottom.addEventListener("click", function () {
var collapsed = bottomPanel.classList.toggle("collapsed");
toggleBottom.textContent = collapsed ? "▲" : "▼";
});
}
var bottomTabs = document.querySelectorAll(".bottom-tab");
for (var i = 0; bottomTabs.length > i; i++) {
bottomTabs.item(i).addEventListener("click", function () {
var tabName = this.getAttribute("data-tab");
if (tabName) switchBottomTab(tabName);
});
}
var btnClearBottom = byId("btn-clear-bottom");
if (btnClearBottom) {
btnClearBottom.addEventListener("click", function () {
if (activeBottomTab === "console" && byId("console-output")) {
byId("console-output").textContent = "";
} else if (activeBottomTab === "gcode" && byId("gcode-output")) {
byId("gcode-output").value = "";
} else if (activeBottomTab === "log" && byId("log-output")) {
byId("log-output").textContent = "";
}
});
}
var saveWrap = document.querySelector(".split-btn-wrap");
var btnSaveMenu = byId("btn-save-menu");
if (btnSaveMenu && saveWrap) {
btnSaveMenu.addEventListener("click", function (e) {
e.stopPropagation();
saveWrap.classList.toggle("open");
});
document.addEventListener("click", function () {
saveWrap.classList.remove("open");
});
}
}
function bindToolbarAndMachine() {
var bind = function (id, fn) {
var el = byId(id);
if (el) el.addEventListener("click", fn);
};
bind("btn-new", function () {
if (!window.LaserApp) return;
if (window.LaserState.parts.length > 0 && !confirm("Очистить текущую заготовку?")) return;
window.LaserApp.newProject();
appendLog("Создан новый пустой проект.");
});
bind("btn-undo", function () {
if (window.LaserApp && window.LaserApp.undo()) {
setHint("Действие отменено (Ctrl+Z)");
}
});
bind("btn-delete", function () {
if (window.LaserApp) window.LaserApp.deleteSelected();
});
bind("btn-zoom-reset", function () {
if (window.LaserCanvas && typeof window.LaserCanvas.zoomToFit === "function") {
window.LaserCanvas.zoomToFit();
}
});
bind("btn-add-layer-quick", function () {
if (window.LaserApp) window.LaserApp.addLayer("cut");
});
bind("btn-add-layer", function () {
if (window.LaserApp) window.LaserApp.addLayer("cut");
});
bind("btn-preview-path", function () {
var st = window.LaserState;
if (!st) return;
st.showCutPreview = !st.showCutPreview;
var btn = byId("btn-preview-path");
if (btn) btn.classList.toggle("tool-btn-accent", st.showCutPreview);
if (window.LaserCanvas && typeof window.LaserCanvas.render === "function") {
window.LaserCanvas.render();
}
});
bind("serial-status-pill", async function () {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) return;
var statusWord = window.LaserState && window.LaserState.machine
? String(window.LaserState.machine.status || "")
: "";
if (statusWord.indexOf("Alarm") !== 0) return;
try {
await window.GrblDriver.sendCommandAndWait("$X", 5000);
await window.GrblDriver.requestImmediateStatus();
appendConsole("[Разблокировка] Отправлена команда $X.");
setHint("Блокировка Alarm снята ($X)");
} catch (err) {
appendConsole("[Ошибка $X]: " + (err.message || err));
setHint("Не удалось снять Alarm — проверьте концевики и кнопку E-Stop");
}
});
bind("btn-serial-connect", async function () {
if (!window.GrblDriver) return;
try {
if (window.GrblDriver.isConnected()) {
await window.GrblDriver.disconnect();
} else {
await window.GrblDriver.connect();
}
} catch (err) {
appendConsole("[USB Ошибка]: " + (err.message || err));
setHint("Ошибка подключения USB");
}
});
bind("btn-estop", async function () {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) return;
var btnPause = byId("btn-cut-pause");
if (btnPause) btnPause.textContent = "⏸ Пауза";
await window.GrblDriver.softReset();
window.LaserState.machine.aimOn = false;
if (window.LaserJogPanel) window.LaserJogPanel.syncAimButton();
appendConsole("[СТОП] Отправлен сброс контроллера (0x18).");
setHint("АВАРИЙНЫЙ СТОП выполнен");
});
var sendCmd = async function () {
var inp = byId("console-cmd-input");
if (!inp) return;
var cmd = inp.value.trim();
if (!cmd) return;
inp.value = "";
appendConsole("> " + cmd);
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
appendConsole("[Нет связи с контроллером]");
return;
}
try {
await window.GrblDriver.sendLine(cmd);
} catch (err) {
appendConsole("[Ошибка]: " + (err.message || err));
}
};
bind("btn-console-send", sendCmd);
var cmdInp = byId("console-cmd-input");
if (cmdInp) {
cmdInp.addEventListener("keydown", function (e) {
if (e.key === "Enter") {
e.preventDefault();
sendCmd();
}
});
}
if (window.GrblDriver) {
window.GrblDriver.on("onLine", function (line) {
appendConsole(line);
});
window.GrblDriver.on("onControllerInfo", function () {
updateStatusPillDisplay();
});
window.GrblDriver.on("onConnection", function (info) {
var btnConn = byId("btn-serial-connect");
if (info.connected) {
if (btnConn) btnConn.textContent = "🔌 Отключить USB";
updateStatusPillDisplay("Подключён");
appendLog("Подключено к контроллеру по USB (115200 бод).");
} else {
if (btnConn) btnConn.textContent = "🔌 Подключить USB";
updateStatusPillDisplay();
appendLog("Соединение с контроллером закрыто.");
}
});
window.GrblDriver.on("onStatus", function (st) {
if (!window.GrblDriver.isConnected()) return;
var statusWord = String(st.status || "");
updateStatusPillDisplay(statusWord);
var btnPause = byId("btn-cut-pause");
if (btnPause && !btnPause.disabled) {
if (statusWord.indexOf("Hold") === 0) {
btnPause.textContent = "▶️ Продолжить";
} else if (statusWord === "Run") {
btnPause.textContent = "⏸ Пауза";
}
}
});
}
}
function bindHotkeys() {
document.addEventListener("keydown", function (e) {
var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
if (tag === "input" || tag === "textarea" || tag === "select") return;
if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
e.preventDefault();
if (window.LaserApp && window.LaserApp.undo()) {
setHint("Действие отменено (Ctrl+Z)");
}
} else if ((e.ctrlKey || e.metaKey) && e.code === "KeyD") {
e.preventDefault();
if (window.LaserApp) window.LaserApp.duplicateSelected();
} else if (e.key === "Delete" || e.key === "Backspace") {
e.preventDefault();
if (window.LaserApp) window.LaserApp.deleteSelected();
} else if (e.key === "Escape") {
if (window.LaserApp) window.LaserApp.selectPart(null);
}
});
}
function init() {
bindStockAndMargins();
bindPanelsAndMenus();
bindToolbarAndMachine();
bindHotkeys();
refreshAll();
updateStatusPillDisplay();
if (window.LaserJogPanel && typeof window.LaserJogPanel.init === "function") {
window.LaserJogPanel.init();
}
}
window.LaserUI = {
init: init,
refreshAll: refreshAll,
refreshPartsList: refreshPartsList,
refreshLayerPalette: refreshLayerPalette,
syncStockControls: syncStockControls,
switchBottomTab: switchBottomTab,
appendConsole: appendConsole,
appendLog: appendLog,
setHint: setHint
};
if (document.readyState === "loading") {
document.addEventListener("DOMContentLoaded", init);
} else {
init();
}
})();
