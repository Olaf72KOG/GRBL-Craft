(function () {
"use strict";
var currentProjectFileName = "raskroy_01.json";
var currentFileHandle = null;
var wakeLockSentinel = null;
var isPaused = false;
var cutStopRequested = false;
var skipContourRequested = false;
var skipBtnEl = null;
var dxfFileInput = null;
var jsonFileInput = null;
function logConsole(msg) {
if (window.LaserUI && typeof window.LaserUI.appendConsole === "function") {
window.LaserUI.appendConsole(msg);
}
}
function logEvent(msg) {
var box = document.getElementById("log-output");
if (!box) return;
var time = new Date().toLocaleTimeString();
box.textContent += "\n[" + time + "] " + msg;
box.scrollTop = box.scrollHeight;
}
function setHint(msg) {
if (window.LaserUI && typeof window.LaserUI.setHint === "function") {
window.LaserUI.setHint(msg);
}
}
function updateProjectTitle(fileName) {
if (fileName) currentProjectFileName = fileName;
var el = document.getElementById("project-name");
if (el) el.textContent = currentProjectFileName;
}
function readFileAsText(file) {
return new Promise(function (resolve, reject) {
var reader = new FileReader();
reader.onload = function () { resolve(String(reader.result || "")); };
reader.onerror = function () { reject(new Error("Не удалось прочитать файл: " + file.name)); };
reader.readAsText(file);
});
}
async function importDxfFiles(fileList) {
var st = window.LaserState;
var app = window.LaserApp;
var importer = window.LaserDxfImporter;
if (!st || !app || !importer || !fileList || fileList.length === 0) return;
var files = Array.prototype.slice.call(fileList).filter(function (f) {
return /\.dxf$/i.test(f.name);
});
if (files.length === 0) {
setHint("Выберите файлы с расширением .dxf");
return;
}
app.pushHistory();
var cursorX = st.marginX + 2;
var cursorY = st.marginY + 2;
var rowMaxH = 0;
var importedCount = 0;
if (st.parts.length > 0 && window.LaserGeom2D) {
var b = window.LaserGeom2D.getLayoutBounds(st.parts, st.layers);
if (b.width > 0 || b.height > 0) {
cursorX = Math.round((b.maxX + 5) * 10) / 10;
cursorY = Math.round(b.minY * 10) / 10;
}
}
for (var i = 0; files.length > i; i++) {
var file = files[i];
try {
var text = await readFileAsText(file);
var parsed = importer.parseDxfText(text, file.name);
if (cursorX + parsed.width > st.stockWidth - st.marginX && cursorX > st.marginX + 2) {
cursorX = st.marginX + 2;
cursorY = Math.round((cursorY + rowMaxH + 5) * 10) / 10;
rowMaxH = 0;
}
app.addDxfPart(parsed, cursorX, cursorY, true);
cursorX = Math.round((cursorX + parsed.width + 5) * 10) / 10;
if (parsed.height > rowMaxH) rowMaxH = parsed.height;
importedCount++;
logEvent("Импортирован DXF: " + file.name + " (" + parsed.width + " × " + parsed.height + " мм)");
} catch (err) {
logConsole("[Ошибка DXF]: " + (err.message || err));
logEvent("Ошибка импорта " + file.name + ": " + (err.message || err));
}
}
if (importedCount > 0) {
setHint("Загружено деталей из DXF: " + importedCount);
if (window.LaserCanvas && typeof window.LaserCanvas.zoomToFit === "function") {
window.LaserCanvas.zoomToFit();
}
}
}
function downloadTextFile(content, fileName, mimeType) {
var blob = new Blob([content], { type: mimeType || "text/plain;charset=utf-8" });
var url = URL.createObjectURL(blob);
var a = document.createElement("a");
a.href = url;
a.download = fileName;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}
function buildProjectJsonString() {
var st = window.LaserState;
if (!st) return "";
var payload = {
app: "LaserFlow",
version: 2,
savedAt: new Date().toISOString(),
stockWidth: st.stockWidth,
stockHeight: st.stockHeight,
marginX: st.marginX,
marginY: st.marginY,
layers: st.layers,
parts: st.parts
};
return JSON.stringify(payload, null, 2);
}
async function saveProjectJson(forceSaveAs) {
var jsonText = buildProjectJsonString();
if (!jsonText) return;
if ("showSaveFilePicker" in window) {
try {
var handle = currentFileHandle;
if (forceSaveAs || !handle) {
handle = await window.showSaveFilePicker({
suggestedName: currentProjectFileName,
types: [
{
description: "Проект LaserFlow (.json)",
accept: { "application/json": [".json"] }
}
]
});
currentFileHandle = handle;
updateProjectTitle(handle.name);
}
var writable = await handle.createWritable();
await writable.write(jsonText);
await writable.close();
logEvent("Проект сохранён: " + handle.name);
setHint("✅ Проект сохранён в файл «" + handle.name + "»");
return;
} catch (err) {
if (err && err.name === "AbortError") {
setHint("Сохранение отменено");
return;
}
currentFileHandle = null;
logConsole("[Сохранение]: переход на стандартное скачивание (" + (err.message || err) + ")");
}
}
var targetName = currentProjectFileName;
if (forceSaveAs) {
var entered = window.prompt("Введите имя файла проекта (.json):", targetName);
if (!entered) return;
targetName = entered.trim();
if (!/\.json$/i.test(targetName)) targetName += ".json";
updateProjectTitle(targetName);
}
downloadTextFile(jsonText, targetName, "application/json;charset=utf-8");
logEvent("Проект скачан: " + targetName);
setHint("Проект скачан в Загрузки: " + targetName);
}
async function applyLoadedProjectText(text, fileName, handle) {
var st = window.LaserState;
var app = window.LaserApp;
if (!st || !app) return;
var data = JSON.parse(text);
if (!data || !Array.isArray(data.parts)) {
throw new Error("Некорректный формат файла проекта LaserFlow.");
}
app.pushHistory();
if (Array.isArray(data.layers) && data.layers.length > 0) {
st.layers = data.layers;
st.activeLayerId = data.layers[0].id;
app.saveLayers();
}
st.parts = data.parts;
st.selectedPartIds = new Array();
st.selectedContourRefs = new Array();
app.setStockAndMargins(data.stockWidth, data.stockHeight, data.marginX, data.marginY);
app.markZeroDirty();
currentFileHandle = handle || null;
updateProjectTitle(fileName);
if (window.LaserCanvas && typeof window.LaserCanvas.zoomToFit === "function") {
window.LaserCanvas.zoomToFit();
}
logEvent("Открыт проект: " + fileName + " (деталей: " + st.parts.length + ")");
setHint("Проект «" + fileName + "» загружен");
}
async function triggerOpenProject() {
if ("showOpenFilePicker" in window) {
try {
var handles = await window.showOpenFilePicker({
multiple: false,
types: [
{
description: "Проект LaserFlow (.json)",
accept: { "application/json": [".json"] }
}
]
});
if (!handles || !handles[0]) return;
var file = await handles[0].getFile();
var text = await file.text();
await applyLoadedProjectText(text, file.name, handles[0]);
return;
} catch (err) {
if (err && err.name === "AbortError") return;
}
}
if (jsonFileInput) jsonFileInput.click();
}
async function openProjectJson(file) {
if (!file) return;
try {
var text = await readFileAsText(file);
await applyLoadedProjectText(text, file.name, null);
} catch (err) {
logConsole("[Ошибка открытия проекта]: " + (err.message || err));
setHint("Ошибка чтения файла проекта");
}
}
function openBottomTab(tabName) {
var panel = document.getElementById("bottom-panel");
if (panel) panel.classList.remove("collapsed");
var tabs = document.querySelectorAll(".bottom-tab");
for (var i = 0; tabs.length > i; i++) {
var t = tabs[i];
var isTarget = t.getAttribute("data-tab") === tabName;
t.classList.toggle("active", isTarget);
}
var paneConsole = document.getElementById("tab-pane-console");
var paneGcode = document.getElementById("gcode-output");
var paneLog = document.getElementById("log-output");
if (paneConsole) paneConsole.style.display = tabName === "console" ? "flex" : "none";
if (paneGcode) paneGcode.style.display = tabName === "gcode" ? "block" : "none";
if (paneLog) paneLog.style.display = tabName === "log" ? "block" : "none";
}
function buildGcodeToEditor(switchTab) {
if (!window.LaserGcodeGen) return "";
var code = window.LaserGcodeGen.generateGcode();
var out = document.getElementById("gcode-output");
if (out) out.value = code;
if (switchTab) openBottomTab("gcode");
logEvent("Сгенерирован G-code (" + code.split("\n").length + " строк)");
setHint("G-code успешно собран по активным слоям");
return code;
}
function downloadGcodeFile() {
var code = buildGcodeToEditor(false);
if (!code) return;
var ncName = currentProjectFileName.replace(/\.json$/i, "") + ".nc";
downloadTextFile(code, ncName, "text/plain;charset=utf-8");
logEvent("Скачан файл G-code: " + ncName);
setHint("Файл " + ncName + " сохранён на диск");
}
async function requestWakeLock() {
try {
if ("wakeLock" in navigator && !wakeLockSentinel) {
wakeLockSentinel = await navigator.wakeLock.request("screen");
}
} catch (e) {}
}
async function releaseWakeLock() {
try {
if (wakeLockSentinel) {
await wakeLockSentinel.release();
wakeLockSentinel = null;
}
} catch (e) {}
}
function ensureSkipButton() {
if (skipBtnEl) return skipBtnEl;
var btnFrame = document.getElementById("btn-frame");
if (!btnFrame || !btnFrame.parentNode) return null;
skipBtnEl = document.createElement("button");
skipBtnEl.id = "btn-cut-skip";
skipBtnEl.type = "button";
skipBtnEl.className = "tool-btn";
skipBtnEl.style.display = "none";
skipBtnEl.style.borderColor = "rgba(56, 189, 248, 0.55)";
skipBtnEl.style.color = "#7dd3fc";
skipBtnEl.title = "Мгновенно прервать текущий контур и перейти к следующему контуру/слою";
skipBtnEl.textContent = "⏭ След. контур";
skipBtnEl.addEventListener("click", triggerSkipCurrentContour);
btnFrame.parentNode.insertBefore(skipBtnEl, btnFrame.nextSibling);
return skipBtnEl;
}
function syncJobButtons(running) {
var btnStart = document.getElementById("btn-cut-start");
var btnFrame = document.getElementById("btn-frame");
var btnPause = document.getElementById("btn-cut-pause");
var btnSkip = ensureSkipButton();
if (btnStart) btnStart.disabled = running;
if (btnFrame) {
btnFrame.disabled = running;
btnFrame.style.display = running ? "none" : "inline-flex";
}
if (btnSkip) {
btnSkip.style.display = running ? "inline-flex" : "none";
btnSkip.disabled = !running;
}
if (btnPause) {
btnPause.disabled = !running;
if (!running) {
isPaused = false;
btnPause.textContent = "⏸ Пауза";
}
}
}
function waitMs(ms) {
return new Promise(function (resolve) {
setTimeout(resolve, ms);
});
}
function getSavedOriginMpos() {
var machine = window.LaserState ? window.LaserState.machine : null;
if (machine && typeof machine.originMposX === "number" && typeof machine.originMposY === "number") {
return { x: machine.originMposX, y: machine.originMposY };
}
try {
var raw = localStorage.getItem("laserflow_blackbox_v1");
if (raw) {
var box = JSON.parse(raw);
if (box && typeof box.originMposX === "number" && typeof box.originMposY === "number") {
return { x: box.originMposX, y: box.originMposY };
}
}
} catch (e) {}
return null;
}
async function restoreWorkZeroInPlace() {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) return;
if (typeof window.GrblDriver.requestImmediateStatus === "function") {
await window.GrblDriver.requestImmediateStatus();
await waitMs(80);
}
var machine = window.LaserState ? window.LaserState.machine : null;
var statusWord = machine ? String(machine.status || "") : "";
if (statusWord.indexOf("Alarm") === 0) {
await window.GrblDriver.sendCommandAndWait("$X", 5000);
await waitMs(40);
}
var origin = getSavedOriginMpos();
if (origin && machine && typeof machine.mposX === "number" && typeof machine.mposY === "number") {
var wx = Math.round((machine.mposX - origin.x) * 1000) / 1000;
var wy = Math.round((machine.mposY - origin.y) * 1000) / 1000;
await window.GrblDriver.sendCommandAndWait("G92 X" + wx + " Y" + wy, 5000);
machine.x = wx;
machine.y = wy;
machine.isZeroSet = true;
}
await window.GrblDriver.sendCommandAndWait("G21", 5000);
await window.GrblDriver.sendCommandAndWait("G90", 5000);
await window.GrblDriver.sendCommandAndWait("M5", 5000);
}
async function triggerSkipCurrentContour() {
if (window.LaserProStub) {
window.LaserProStub.show("Переход к следующему контуру", "Мгновенный пропуск текущего контура с сохранением рабочего нуля на месте доступен в полной версии LaserFlow.");
}
}
function checkLayoutBoundsSafety() {
var st = window.LaserState;
var G = window.LaserGeom2D;
if (!st || !G) return true;
var b = G.getLayoutBounds(st.parts, st.layers);
if (0 >= b.width && 0 >= b.height) return true;
var mw = Number(st.machineWidth) || 380;
var mh = Number(st.machineHeight) || 380;
var outMachine = (
-0.05 > b.minX ||
b.maxX > mw + 0.05 ||
-0.05 > b.minY ||
b.maxY > mh + 0.05
);
if (outMachine) {
var msgBed = "⚠️ ОПАСНОСТЬ УДАРА КАРЕТКИ!\n\n" +
"Раскладка (X: " + b.minX.toFixed(1) + "…" + b.maxX.toFixed(1) + " мм, " +
"Y: " + b.minY.toFixed(1) + "…" + b.maxY.toFixed(1) + " мм) " +
"выходит за пределы рабочего поля станка (" + mw + " × " + mh + " мм).\n\n" +
"Поскольку на станке нет концевых датчиков, каретка может упереться в раму. Всё равно продолжить?";
return window.confirm(msgBed);
}
var outSafe = (
st.marginX - 0.05 > b.minX ||
b.maxX > st.stockWidth - st.marginX + 0.05 ||
st.marginY - 0.05 > b.minY ||
b.maxY > st.stockHeight - st.marginY + 0.05
);
if (outSafe) {
return window.confirm("Внимание! Часть деталей выходит за пределы безопасных отступов заготовки. Всё равно продолжить?");
}
return true;
}
async function ensureAutoZeroIfChecked() {
var chk = document.getElementById("chk-auto-zero");
var st = window.LaserState;
if (!chk || !chk.checked || !window.LaserJogPanel) return;
if (st && st.machine && st.machine.isZeroSet) {
return;
}
await window.LaserJogPanel.setWorkZero(true);
}
function isLayerStillEnabled(layerId) {
var st = window.LaserState;
if (st && Array.isArray(st.layers)) {
for (var i = 0; st.layers.length > i; i++) {
if (st.layers.at(i).id === layerId && !st.layers.at(i).enabled) {
if (window.LaserProStub) {
window.LaserProStub.show("Пропуск слоя на паузе", "Отключение оставшихся контуров слоя прямо во время паузы доступно в полной версии LaserFlow.");
}
break;
}
}
}
return true;
}
async function runFrameJob() {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
setHint("Подключите станок по USB перед запуском «Рамки»");
return;
}
if (!window.LaserGcodeGen || !window.LaserJogPanel) return;
var aimS = window.LaserJogPanel.getSafeAimPower();
var lines = window.LaserGcodeGen.generateFrameGcode(aimS);
if (lines.length === 0) {
setHint("На заготовке нет активных деталей для обхода рамки");
return;
}
if (!checkLayoutBoundsSafety()) return;
syncJobButtons(true);
if (skipBtnEl) skipBtnEl.style.display = "none";
try {
await ensureAutoZeroIfChecked();
await window.LaserJogPanel.runCountdown("Обход рамки");
logConsole("[Рамка] Старт обхода габаритов раскладки (S" + aimS + ")…");
await window.GrblDriver.streamLines(lines);
logConsole("[Рамка] Обход завершён.");
setHint("Обход рамки завершён");
} catch (err) {
logConsole("[Ошибка рамки]: " + (err.message || err));
setHint("Ошибка при выполнении рамки");
} finally {
syncJobButtons(false);
}
}
async function runCutJob() {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
setHint("Подключите станок по USB перед запуском резки");
return;
}
if (!window.LaserGcodeGen) return;
if (!checkLayoutBoundsSafety()) return;
buildGcodeToEditor(false);
var plan = window.LaserGcodeGen.buildPlan();
if (!plan || plan.layersPlan.length === 0) {
setHint("Нет активных слоёв или контуров для резки");
return;
}
var totalContours = 0;
for (var t = 0; plan.layersPlan.length > t; t++) {
totalContours += plan.layersPlan[t].contours.length;
}
cutStopRequested = false;
skipContourRequested = false;
syncJobButtons(true);
await requestWakeLock();
try {
await ensureAutoZeroIfChecked();
if (window.LaserJogPanel) {
await window.LaserJogPanel.runCountdown("Резка по слоям");
}
logConsole("[Резка] Поконтурная подача G-code запущена (слоёв: " +
plan.layersPlan.length + ", контуров: " + totalContours + ")…");
logEvent("Старт резки на станке MKS-DLC32");
await window.GrblDriver.streamLines(["G21", "G90", "M5"]);
var airIsOn = false;
var doneContours = 0;
for (var i = 0; plan.layersPlan.length > i; i++) {
if (cutStopRequested) break;
var entry = plan.layersPlan[i];
var layer = entry.layer;
if (!isLayerStillEnabled(layer.id)) {
logConsole("[Резка] Слой «" + layer.name + "» отключён — пропущен.");
doneContours += entry.contours.length;
continue;
}
if (layer.airAssist && !airIsOn) {
await window.GrblDriver.streamLines(["M8"]);
airIsOn = true;
} else if (!layer.airAssist && airIsOn) {
await window.GrblDriver.streamLines(["M9"]);
airIsOn = false;
}
for (var cIdx = 0; entry.contours.length > cIdx; cIdx++) {
if (cutStopRequested) break;
if (!isLayerStillEnabled(layer.id)) {
logConsole("[Резка] Слой «" + layer.name + "» отключён — переход к следующему слою.");
doneContours += (entry.contours.length - cIdx);
break;
}
var contour = entry.contours[cIdx];
var contourLines = window.LaserGcodeGen.generateContourGcode(contour, layer);
skipContourRequested = false;
if (contourLines.length > 0) {
try {
await window.GrblDriver.streamLines(contourLines);
} catch (streamErr) {
if (skipContourRequested && !cutStopRequested) {
await waitMs(260);
await restoreWorkZeroInPlace();
if (airIsOn) {
await window.GrblDriver.streamLines(["M8"]);
}
skipContourRequested = false;
logConsole("[Пропуск] Контур " + (cIdx + 1) + "/" + entry.contours.length +
" прерван. Ноль сохранён, переход дальше.");
} else {
throw streamErr;
}
}
}
doneContours++;
var pct = Math.round((doneContours / Math.max(1, totalContours)) * 100);
setHint("🔥 Резка: " + pct + "% · Слой «" + layer.name + "» (" +
(cIdx + 1) + "/" + entry.contours.length + ")");
}
}
if (!cutStopRequested) {
var endLines = new Array();
if (airIsOn) endLines.push("M9");
endLines.push("M5");
endLines.push("G0 X0 Y0");
await window.GrblDriver.streamLines(endLines);
logConsole("[Резка] Задание успешно завершено!");
logEvent("Резка завершена");
setHint("✅ Резка успешно завершена!");
}
} catch (err) {
if (!cutStopRequested) {
logConsole("[Ошибка резки]: " + (err.message || err));
logEvent("Резка прервана: " + (err.message || err));
setHint("Резка прервана или возникла ошибка");
}
} finally {
skipContourRequested = false;
await releaseWakeLock();
syncJobButtons(false);
}
}
function setupHiddenInputs() {
dxfFileInput = document.createElement("input");
dxfFileInput.type = "file";
dxfFileInput.accept = ".dxf";
dxfFileInput.multiple = true;
dxfFileInput.style.display = "none";
dxfFileInput.addEventListener("change", function () {
importDxfFiles(dxfFileInput.files);
dxfFileInput.value = "";
});
document.body.appendChild(dxfFileInput);
jsonFileInput = document.createElement("input");
jsonFileInput.type = "file";
jsonFileInput.accept = ".json";
jsonFileInput.style.display = "none";
jsonFileInput.addEventListener("change", function () {
if (jsonFileInput.files && jsonFileInput.files.item(0)) {
openProjectJson(jsonFileInput.files.item(0));
}
jsonFileInput.value = "";
});
document.body.appendChild(jsonFileInput);
}
function setupDragAndDrop() {
var wrapper = document.getElementById("canvas-wrapper");
if (!wrapper) return;
wrapper.addEventListener("dragover", function (e) {
e.preventDefault();
});
wrapper.addEventListener("drop", function (e) {
e.preventDefault();
if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
importDxfFiles(e.dataTransfer.files);
}
});
}
function init() {
setupHiddenInputs();
setupDragAndDrop();
ensureSkipButton();
var bind = function (id, fn) {
var el = document.getElementById(id);
if (el) el.addEventListener("click", fn);
};
bind("btn-import-dxf", function () { if (dxfFileInput) dxfFileInput.click(); });
bind("btn-open", triggerOpenProject);
bind("btn-save", function () { saveProjectJson(false); });
bind("menu-save", function () { saveProjectJson(false); });
bind("menu-save-as", function () { saveProjectJson(true); });
bind("btn-build-gcode", function () { buildGcodeToEditor(true); });
bind("btn-download-gcode", downloadGcodeFile);
bind("btn-frame", runFrameJob);
bind("btn-cut-start", runCutJob);
bind("btn-new", function () {
currentFileHandle = null;
updateProjectTitle("raskroy_01.json");
});
bind("btn-cut-pause", function () {
if (!window.GrblDriver) return;
var btn = document.getElementById("btn-cut-pause");
if (!isPaused) {
window.GrblDriver.pause();
isPaused = true;
if (btn) btn.textContent = "▶️ Продолжить";
setHint("⏸ Пауза резки (!)");
} else {
window.GrblDriver.resume();
isPaused = false;
if (btn) btn.textContent = "⏸ Пауза";
setHint("▶️ Резка продолжена (~)");
}
});
bind("btn-estop", function () {
cutStopRequested = true;
skipContourRequested = false;
if (window.GrblDriver) {
window.GrblDriver.softReset();
logConsole("[СТОП] Отправлен аварийный сброс GRBL (Ctrl+X / 0x18)!");
setHint("🛑 Аварийный стоп выполнен");
}
releaseWakeLock();
syncJobButtons(false);
});
window.addEventListener("keydown", function (e) {
if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
e.preventDefault();
saveProjectJson(Boolean(e.shiftKey));
}
});
window.addEventListener("beforeunload", function (e) {
if (window.GrblDriver && window.GrblDriver.isStreaming()) {
e.preventDefault();
e.returnValue = "";
}
});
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
window.LaserFileIO = {
init: safeInit,
importDxfFiles: importDxfFiles,
buildGcodeToEditor: buildGcodeToEditor,
downloadGcodeFile: downloadGcodeFile,
runFrameJob: runFrameJob,
runCutJob: runCutJob
};
})();
