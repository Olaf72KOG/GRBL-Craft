(function () {
"use strict";
var CONTACT_TEXT = "Полная версия LaserFlow — пишите в Telegram";
var modalEl = null;
var titleEl = null;
var descEl = null;
var isHoming = false;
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
function ensureModal() {
if (modalEl) return modalEl;
modalEl = document.createElement("div");
modalEl.id = "pro-stub-modal";
modalEl.style.position = "fixed";
modalEl.style.inset = "0";
modalEl.style.backgroundColor = "rgba(2, 6, 23, 0.78)";
modalEl.style.display = "none";
modalEl.style.alignItems = "center";
modalEl.style.justifyContent = "center";
modalEl.style.zIndex = "2200";
var box = document.createElement("div");
box.style.width = "400px";
box.style.maxWidth = "92vw";
box.style.backgroundColor = "#1e293b";
box.style.border = "1px solid #38bdf8";
box.style.borderRadius = "8px";
box.style.padding = "14px 16px";
box.style.boxShadow = "0 18px 40px rgba(0, 0, 0, 0.65)";
box.style.display = "flex";
box.style.flexDirection = "column";
box.style.gap = "10px";
box.style.color = "#f1f5f9";
titleEl = document.createElement("div");
titleEl.style.fontSize = "14px";
titleEl.style.fontWeight = "700";
titleEl.style.color = "#38bdf8";
descEl = document.createElement("div");
descEl.style.fontSize = "12.5px";
descEl.style.lineHeight = "1.45";
descEl.style.color = "#cbd5e1";
var contactEl = document.createElement("div");
contactEl.style.fontSize = "12px";
contactEl.style.padding = "8px 10px";
contactEl.style.borderRadius = "5px";
contactEl.style.backgroundColor = "#0f172a";
contactEl.style.border = "1px solid #334155";
contactEl.style.color = "#fde68a";
contactEl.textContent = CONTACT_TEXT;
var footer = document.createElement("div");
footer.style.display = "flex";
footer.style.justifyContent = "flex-end";
var btnOk = document.createElement("button");
btnOk.type = "button";
btnOk.className = "tool-btn tool-btn-accent";
btnOk.textContent = "Понятно";
btnOk.addEventListener("click", close);
footer.appendChild(btnOk);
box.appendChild(titleEl);
box.appendChild(descEl);
box.appendChild(contactEl);
box.appendChild(footer);
modalEl.appendChild(box);
modalEl.addEventListener("click", function (e) {
if (e.target === modalEl) close();
});
window.addEventListener("keydown", function (e) {
if (e.key === "Escape" && modalEl && modalEl.style.display === "flex") {
close();
}
});
document.body.appendChild(modalEl);
return modalEl;
}
function show(featureTitle, shortBenefit) {
var el = ensureModal();
titleEl.textContent = "🔒 " + (featureTitle || "Функция полной версии");
descEl.textContent = shortBenefit || "Эта возможность доступна в полной версии LaserFlow.";
el.style.display = "flex";
}
function close() {
if (modalEl) modalEl.style.display = "none";
}
async function runHomingCycle() {
if (!window.GrblDriver || !window.GrblDriver.isConnected()) {
setHint("Подключите станок по USB перед поиском дома ($H)");
return;
}
if (window.GrblDriver.isStreaming() || isHoming) {
setHint("Станок уже выполняет команду");
return;
}
var machine = window.LaserState ? window.LaserState.machine : null;
var settings = machine && machine.grblSettings ? machine.grblSettings : null;
var raw22 = settings ? settings["$22"] : undefined;
if (raw22 !== undefined && Number(raw22) === 0) {
logConsole("[Домой] Поиск дома отключён ($22=0). Включите $22=1 в окне «⚙️ Параметры $$» при наличии концевиков.");
setHint("Поиск дома отключён ($22=0) — настройте концевики в «⚙️ Параметры $$»");
return;
}
var homeBtn = document.getElementById("btn-home-machine");
isHoming = true;
if (homeBtn) homeBtn.disabled = true;
try {
if (window.LaserJogPanel && machine && machine.aimOn) {
await window.LaserJogPanel.toggleAimLaser(false);
}
var statusWord = machine ? String(machine.status || "") : "";
if (statusWord.indexOf("Alarm") === 0) {
await window.GrblDriver.sendCommandAndWait("$X", 5000);
}
await window.GrblDriver.sendCommandAndWait("M5", 5000);
logConsole("[Домой] Запуск поиска концевиков ($H)…");
setHint("🏠 Поиск концевиков ($H)…");
await window.GrblDriver.sendCommandAndWait("$H", 60000);
if (window.LaserApp && typeof window.LaserApp.markZeroDirty === "function") {
window.LaserApp.markZeroDirty();
}
if (typeof window.GrblDriver.requestImmediateStatus === "function") {
await window.GrblDriver.requestImmediateStatus();
}
logConsole("[Домой] Поиск дома завершён ($H).");
setHint("✅ Станок остановлен на концевиках ($H)");
} catch (err) {
logConsole("[Ошибка $H]: " + (err.message || err));
setHint("Ошибка поиска дома ($H) — проверьте концевики и параметры $22/$23/$5");
} finally {
isHoming = false;
if (homeBtn) homeBtn.disabled = false;
}
}
function injectSwatchTypographyStyle() {
if (document.getElementById("lf-palette-grid-style")) return;
var stEl = document.createElement("style");
stEl.id = "lf-palette-grid-style";
stEl.textContent =
"#layer-swatches .layer-swatch {" +
"  height: 25px;" +
"  font-size: 12px;" +
"  padding: 0 9px;" +
"  flex-shrink: 0;" +
"}";
document.head.appendChild(stEl);
}
function setupLayerPaletteLayout() {
injectSwatchTypographyStyle();
var bar = document.getElementById("layer-palette-bar");
var swatches = document.getElementById("layer-swatches");
var addBtn = document.getElementById("btn-add-layer-quick");
if (!bar || !swatches) return;
bar.style.flexDirection = "column";
bar.style.alignItems = "stretch";
bar.style.height = "auto";
bar.style.minHeight = "34px";
bar.style.padding = "5px 8px";
bar.style.gap = "5px";
bar.style.overflowX = "visible";
bar.style.overflowY = "visible";
var topRow = document.getElementById("layer-palette-top-row");
if (!topRow) {
topRow = document.createElement("div");
topRow.id = "layer-palette-top-row";
topRow.style.display = "flex";
topRow.style.alignItems = "flex-start";
topRow.style.gap = "6px";
topRow.style.width = "100%";
var lbl = bar.querySelector(".palette-label");
if (lbl) {
lbl.style.lineHeight = "25px";
lbl.style.flexShrink = "0";
topRow.appendChild(lbl);
}
topRow.appendChild(swatches);
bar.insertBefore(topRow, bar.firstChild);
}
swatches.style.display = "flex";
swatches.style.flexWrap = "wrap";
swatches.style.alignItems = "center";
swatches.style.gap = "5px";
swatches.style.flex = "1";
swatches.style.maxHeight = "62px";
swatches.style.overflowX = "hidden";
swatches.style.overflowY = "auto";
swatches.style.paddingRight = "2px";
var actionsRow = document.getElementById("layer-palette-actions-row");
if (!actionsRow) {
actionsRow = document.createElement("div");
actionsRow.id = "layer-palette-actions-row";
actionsRow.style.display = "flex";
actionsRow.style.alignItems = "center";
actionsRow.style.justifyContent = "space-between";
actionsRow.style.gap = "6px";
actionsRow.style.width = "100%";
actionsRow.style.paddingTop = "4px";
actionsRow.style.borderTop = "1px solid rgba(51, 65, 85, 0.55)";
var leftGroup = document.createElement("div");
leftGroup.id = "layer-palette-left-btns";
leftGroup.style.display = "flex";
leftGroup.style.alignItems = "center";
leftGroup.style.gap = "5px";
var rightGroup = document.createElement("div");
rightGroup.id = "layer-palette-right-btns";
rightGroup.style.display = "flex";
rightGroup.style.alignItems = "center";
rightGroup.style.gap = "5px";
actionsRow.appendChild(leftGroup);
actionsRow.appendChild(rightGroup);
bar.appendChild(actionsRow);
}
var leftBtns = document.getElementById("layer-palette-left-btns");
var rightBtns = document.getElementById("layer-palette-right-btns");
if (addBtn && leftBtns && addBtn.parentNode !== leftBtns) {
leftBtns.appendChild(addBtn);
}
var resetBtn = document.getElementById("btn-reset-layers-quick");
if (!resetBtn && leftBtns) {
resetBtn = document.createElement("button");
resetBtn.id = "btn-reset-layers-quick";
resetBtn.type = "button";
resetBtn.className = "mini-btn";
resetBtn.title = "Восстановить 3 слоя по умолчанию (Вырез внутр., Контур внешн., Гравировка)";
resetBtn.textContent = "↺ 3 слоя";
resetBtn.addEventListener("click", function () {
if (!window.LaserApp || typeof window.LaserApp.resetLayers !== "function") return;
if (window.confirm("Восстановить 3 слоя по умолчанию?")) {
window.LaserApp.resetLayers();
setHint("Восстановлены 3 слоя по умолчанию");
}
});
leftBtns.appendChild(resetBtn);
}
if (rightBtns) {
var nestStubBtn = document.getElementById("btn-open-nesting");
if (!nestStubBtn) {
nestStubBtn = document.createElement("button");
nestStubBtn.id = "btn-open-nesting";
nestStubBtn.type = "button";
nestStubBtn.className = "mini-btn";
nestStubBtn.style.borderColor = "rgba(56, 189, 248, 0.55)";
nestStubBtn.style.color = "#7dd3fc";
nestStubBtn.title = "Экономичный раскрой деталей на листе фанеры (полная версия)";
nestStubBtn.textContent = "🧩 Раскрой";
nestStubBtn.addEventListener("click", function () {
show(
"Экономичный раскрой (Nesting)",
"Автоматическая плотная упаковка деталей с учётом поворотов, зеркалирования, вложения в вырезы и подсчётом остатка листа доступна в полной версии LaserFlow."
);
});
rightBtns.appendChild(nestStubBtn);
}
var homeBtn = document.getElementById("btn-home-machine");
if (!homeBtn) {
homeBtn = document.createElement("button");
homeBtn.id = "btn-home-machine";
homeBtn.type = "button";
homeBtn.className = "mini-btn";
homeBtn.title = "Поиск концевых выключателей ($H)";
homeBtn.textContent = "🏠 Домой";
homeBtn.addEventListener("click", runHomingCycle);
rightBtns.appendChild(homeBtn);
}
var fitBtn = document.getElementById("btn-zoom-reset");
if (fitBtn && fitBtn.parentNode !== rightBtns) {
fitBtn.className = "mini-btn";
rightBtns.appendChild(fitBtn);
}
var delBtn = document.getElementById("btn-delete");
if (delBtn && delBtn.parentNode !== rightBtns) {
delBtn.className = "mini-btn";
rightBtns.appendChild(delBtn);
}
}
}
var initialized = false;
function init() {
if (initialized) return;
initialized = true;
setupLayerPaletteLayout();
}
if (document.readyState === "loading") {
document.addEventListener("DOMContentLoaded", init);
} else {
init();
}
window.LaserProStub = {
show: show,
close: close
};
})();
