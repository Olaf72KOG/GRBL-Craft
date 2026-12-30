(function () {
"use strict";
var PARAM_DESCRIPTIONS = {
"$0": "Длительность шагового импульса (мкс)",
"$1": "Задержка удержания шаговых двигателей (мс)",
"$2": "Инверсия порта шаговых импульсов (маска)",
"$3": "Инверсия направления осей X/Y/Z (маска)",
"$4": "Инверсия сигнала разрешения двигателей",
"$5": "Инверсия концевых датчиков",
"$6": "Инверсия входа датчика зонда (Probe)",
"$10": "Маска отчёта статуса (MPos/WPos)",
"$11": "Отклонение на стыках сегментов (мм)",
"$12": "Точность аппроксимации дуг (мм)",
"$13": "Отчёт в дюймах (0 = мм, 1 = дюймы)",
"$20": "Мягкие пределы Soft Limits (0/1)",
"$21": "Жёсткие концевики Hard Limits (0/1)",
"$22": "Цикл поиска дома Homing (0/1)",
"$23": "Инверсия направления поиска дома",
"$24": "Скорость точного наезда на дом (мм/мин)",
"$25": "Скорость быстрого поиска дома (мм/мин)",
"$26": "Задержка дребезга концевиков (мс)",
"$27": "Отскок от концевика после дома (мм)",
"$30": "Макс. обороты / мощность лазера (S max)",
"$31": "Мин. обороты / мощность лазера (S min)",
"$32": "Лазерный режим M4 (1 = включён)",
"$100": "Шагов на миллиметр по оси X (step/mm)",
"$101": "Шагов на миллиметр по оси Y (step/mm)",
"$102": "Шагов на миллиметр по оси Z (step/mm)",
"$110": "Максимальная скорость оси X (мм/мин)",
"$111": "Максимальная скорость оси Y (мм/мин)",
"$112": "Максимальная скорость оси Z (мм/мин)",
"$120": "Ускорение по оси X (мм/с²)",
"$121": "Ускорение по оси Y (мм/с²)",
"$122": "Ускорение по оси Z (мм/с²)",
"$130": "Максимальный ход оси X (мм)",
"$131": "Максимальный ход оси Y (мм)",
"$132": "Максимальный ход оси Z (мм)"
};
var overlayEl = null;
var tbodyEl = null;
var statusNoteEl = null;
function logConsole(msg) {
if (window.LaserUI && typeof window.LaserUI.appendConsole === "function") {
window.LaserUI.appendConsole(msg);
}
}
function createEl(tag, text) {
var el = document.createElement(tag);
if (text !== undefined) el.textContent = text;
return el;
}
function buildModalDom() {
if (overlayEl) return;
overlayEl = createEl("div");
overlayEl.id = "grbl-settings-modal";
overlayEl.style.position = "fixed";
overlayEl.style.inset = "0";
overlayEl.style.backgroundColor = "rgba(2, 6, 23, 0.78)";
overlayEl.style.display = "none";
overlayEl.style.alignItems = "center";
overlayEl.style.justifyContent = "center";
overlayEl.style.zIndex = "2000";
var dialog = createEl("div");
dialog.style.width = "680px";
dialog.style.maxWidth = "94vw";
dialog.style.maxHeight = "84vh";
dialog.style.backgroundColor = "#1e293b";
dialog.style.border = "1px solid #334155";
dialog.style.borderRadius = "8px";
dialog.style.boxShadow = "0 18px 40px rgba(0, 0, 0, 0.65)";
dialog.style.display = "flex";
dialog.style.flexDirection = "column";
dialog.style.overflow = "hidden";
var header = createEl("div");
header.style.display = "flex";
header.style.alignItems = "center";
header.style.justifyContent = "space-between";
header.style.padding = "10px 14px";
header.style.backgroundColor = "#0b1120";
header.style.borderBottom = "1px solid #334155";
var title = createEl("span", "⚙️ Параметры контроллера MKS-DLC32 (GRBL $$)");
title.style.fontWeight = "700";
title.style.fontSize = "13px";
title.style.color = "#f1f5f9";
var btnClose = createEl("button", "✕");
btnClose.type = "button";
btnClose.className = "panel-pin-btn";
btnClose.title = "Закрыть окно (Esc)";
btnClose.addEventListener("click", close);
header.appendChild(title);
header.appendChild(btnClose);
var topBar = createEl("div");
topBar.style.display = "flex";
topBar.style.alignItems = "center";
topBar.style.gap = "8px";
topBar.style.padding = "8px 14px";
topBar.style.backgroundColor = "#162032";
topBar.style.borderBottom = "1px solid #334155";
var btnRefresh = createEl("button", "🔄 Считать из станка ($$)");
btnRefresh.type = "button";
btnRefresh.className = "tool-btn tool-btn-accent";
btnRefresh.addEventListener("click", requestSettingsFromBoard);
statusNoteEl = createEl("span", "");
statusNoteEl.style.fontSize = "11.5px";
statusNoteEl.style.color = "#94a3b8";
topBar.appendChild(btnRefresh);
topBar.appendChild(statusNoteEl);
var tableWrap = createEl("div");
tableWrap.style.flex = "1";
tableWrap.style.overflowY = "auto";
tableWrap.style.padding = "8px 14px";
var table = document.createElement("table");
table.style.width = "100%";
table.style.borderCollapse = "collapse";
table.style.fontSize = "12px";
var thead = document.createElement("thead");
thead.innerHTML =
'<tr style="text-align:left; color:#94a3b8; border-bottom:1px solid #334155;">' +
'<th style="padding:6px 4px; width:64px;">Код</th>' +
'<th style="padding:6px 4px;">Описание параметра</th>' +
'<th style="padding:6px 4px; width:110px;">Значение</th>' +
'<th style="padding:6px 4px; width:86px;">Действие</th>' +
"</tr>";
tbodyEl = document.createElement("tbody");
table.appendChild(thead);
table.appendChild(tbodyEl);
tableWrap.appendChild(table);
var footer = createEl("div");
footer.style.display = "flex";
footer.style.justifyContent = "flex-end";
footer.style.padding = "8px 14px";
footer.style.backgroundColor = "#0b1120";
footer.style.borderTop = "1px solid #334155";
var btnDone = createEl("button", "Закрыть");
btnDone.type = "button";
btnDone.className = "tool-btn";
btnDone.addEventListener("click", close);
footer.appendChild(btnDone);
dialog.appendChild(header);
dialog.appendChild(topBar);
dialog.appendChild(tableWrap);
dialog.appendChild(footer);
overlayEl.appendChild(dialog);
overlayEl.addEventListener("click", function (e) {
if (e.target === overlayEl) close();
});
document.body.appendChild(overlayEl);
}
function sortSettingKeys(keys) {
return keys.sort(function (a, b) {
var na = parseInt(a.replace("$", ""), 10);
var nb = parseInt(b.replace("$", ""), 10);
if (!isNaN(na) && !isNaN(nb)) return na - nb;
return a.localeCompare(b);
});
}
function renderSettingsTable() {
if (!tbodyEl || !window.LaserState) return;
var settings = window.LaserState.machine.grblSettings || {};
var connected = Boolean(window.GrblDriver && window.GrblDriver.isConnected());
if (statusNoteEl) {
statusNoteEl.textContent = connected
? "Станок подключён: изменения записываются прямо в EEPROM платы MKS-DLC32."
: "Станок не подключён: показаны кэшированные параметры по умолчанию.";
}
tbodyEl.innerHTML = "";
var keys = sortSettingKeys(Object.keys(settings));
for (var i = 0; keys.length > i; i++) {
(function (code) {
var tr = document.createElement("tr");
tr.style.borderBottom = "1px solid rgba(51, 65, 85, 0.5)";
var tdCode = createEl("td", code);
tdCode.style.padding = "5px 4px";
tdCode.style.fontFamily = "Consolas, monospace";
tdCode.style.fontWeight = "700";
tdCode.style.color = "#38bdf8";
var descText = PARAM_DESCRIPTIONS[code] || "Параметр прошивки GRBL";
var tdDesc = createEl("td", descText);
tdDesc.style.padding = "5px 4px";
tdDesc.style.color = "#e2e8f0";
var tdVal = document.createElement("td");
tdVal.style.padding = "5px 4px";
var inp = createEl("input");
inp.type = "text";
inp.className = "dark-input";
inp.style.fontFamily = "Consolas, monospace";
inp.value = String(settings[code]);
tdVal.appendChild(inp);
var tdAct = document.createElement("td");
tdAct.style.padding = "5px 4px";
var btnSave = createEl("button", "Записать");
btnSave.type = "button";
btnSave.className = "mini-btn mini-btn-primary";
btnSave.disabled = !connected;
btnSave.title = connected
? "Отправить " + code + "=" + inp.value + " в контроллер"
: "Подключите станок по USB для записи";
btnSave.addEventListener("click", async function () {
var newVal = inp.value.trim();
if (!newVal || !window.GrblDriver || !window.GrblDriver.isConnected()) return;
var cmd = code + "=" + newVal;
try {
await window.GrblDriver.sendCommandAndWait(cmd, 5000);
window.LaserState.machine.grblSettings[code] = newVal;
logConsole("[GRBL] Параметр обновлён: " + cmd);
btnSave.textContent = "✓ OK";
setTimeout(function () { btnSave.textContent = "Записать"; }, 1200);
} catch (err) {
logConsole("[Ошибка записи " + cmd + "]: " + (err.message || err));
}
});
tdAct.appendChild(btnSave);
tr.appendChild(tdCode);
tr.appendChild(tdDesc);
tr.appendChild(tdVal);
tr.appendChild(tdAct);
tbodyEl.appendChild(tr);
})(keys[i]);
}
}
async function requestSettingsFromBoard() {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
renderSettingsTable();
return;
}
try {
await window.GrblDriver.sendLine("$$");
logConsole("[GRBL] Запрос параметров $$ отправлен.");
} catch (err) {
logConsole("[Ошибка запроса $$]: " + (err.message || err));
}
}
function open() {
buildModalDom();
renderSettingsTable();
overlayEl.style.display = "flex";
if (window.GrblDriver && window.GrblDriver.isConnected()) {
requestSettingsFromBoard();
}
}
function close() {
if (overlayEl) overlayEl.style.display = "none";
}
function init() {
var btn = document.getElementById("btn-grbl-settings");
if (btn) btn.addEventListener("click", open);
window.addEventListener("keydown", function (e) {
if (e.key === "Escape" && overlayEl && overlayEl.style.display === "flex") {
close();
}
});
if (window.GrblDriver) {
window.GrblDriver.on("onSetting", function () {
if (overlayEl && overlayEl.style.display === "flex") {
renderSettingsTable();
}
});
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
window.LaserModal = {
init: safeInit,
open: open,
close: close
};
})();
