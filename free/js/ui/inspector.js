(function () {
"use strict";
var splitCounter = 1;
function setHint(msg) {
if (window.LaserUI && typeof window.LaserUI.setHint === "function") {
window.LaserUI.setHint(msg);
}
}
function createEl(tag, className, text) {
var el = document.createElement(tag);
if (className) el.className = className;
if (text !== undefined) el.textContent = text;
return el;
}
function disableWheelOnInput(inp) {
inp.addEventListener("wheel", function (e) {
e.preventDefault();
}, { passive: false });
}
function makeNumberField(labelStr, value, minVal, maxVal, stepVal, onCommit, tooltipText) {
var wrap = createEl("div", "field-group");
var lbl = createEl("label", "", labelStr);
var inp = createEl("input", "dark-input");
inp.type = "number";
inp.value = String(value);
if (minVal !== undefined) inp.min = String(minVal);
if (maxVal !== undefined) inp.max = String(maxVal);
if (stepVal !== undefined) inp.step = String(stepVal);
if (tooltipText) {
wrap.title = tooltipText;
lbl.title = tooltipText;
inp.title = tooltipText;
}
disableWheelOnInput(inp);
inp.addEventListener("change", function () {
var num = Number(inp.value);
if (isNaN(num)) return;
if (minVal !== undefined && minVal > num) num = minVal;
if (maxVal !== undefined && num > maxVal) num = maxVal;
inp.value = String(num);
onCommit(num);
});
wrap.appendChild(lbl);
wrap.appendChild(inp);
return wrap;
}
function createPartFromWorldContours(contourList, baseName, sourceFile, enabledFlag) {
var G = window.LaserGeom2D;
var allPts = new Array();
for (var i = 0; contourList.length > i; i++) {
var pts = contourList.at(i).points;
for (var j = 0; pts.length > j; j++) {
allPts.push(pts.at(j));
}
}
var b = G.getPointsBounds(allPts);
var newContours = contourList.map(function (cnt, idx) {
return {
id: "c_" + (idx + 1),
layerId: cnt.layerId,
closed: cnt.closed,
points: cnt.points.map(function (pt) {
return {
x: Math.round((pt.x - b.minX) * 1000) / 1000,
y: Math.round((pt.y - b.minY) * 1000) / 1000
};
})
};
});
var newId = "part_split_" + splitCounter++;
return {
id: newId,
name: baseName,
sourceFile: sourceFile,
enabled: enabledFlag,
x: Math.round(b.minX * 10) / 10,
y: Math.round(b.minY * 10) / 10,
rotation: 0,
flipX: false,
flipY: false,
baseWidth: Math.round(b.width * 100) / 100,
baseHeight: Math.round(b.height * 100) / 100,
contours: newContours
};
}
function decomposePartToItems(part, forceAllToContours) {
var G = window.LaserGeom2D;
var worldContours = G.getPartWorldContours(part);
if (2 > worldContours.length) {
return new Array(part);
}
var outers = new Array();
var inners = new Array();
for (var i = 0; worldContours.length > i; i++) {
var cur = worldContours.at(i);
var depth = 0;
if (cur.closed && cur.points.length >= 3) {
for (var j = 0; worldContours.length > j; j++) {
if (i === j) continue;
var other = worldContours.at(j);
if (other.closed && other.points.length >= 3) {
if (G.isContourInsideContour(cur.points, other.points)) {
depth++;
}
}
}
}
if (depth % 2 === 0) outers.push(cur);
else inners.push(cur);
}
var splitAll = Boolean(forceAllToContours) || 2 > outers.length;
var created = new Array();
if (splitAll) {
for (var c = 0; worldContours.length > c; c++) {
created.push(createPartFromWorldContours(
new Array(worldContours.at(c)),
part.name + "_" + (c + 1),
part.sourceFile,
part.enabled
));
}
return created;
}
var groups = outers.map(function (o) {
return { outer: o, items: new Array(o) };
});
for (var k = 0; inners.length > k; k++) {
var inn = inners.at(k);
var hostIdx = 0;
var bestArea = Infinity;
for (var g = 0; groups.length > g; g++) {
var hostOuter = groups.at(g).outer;
if (G.isContourInsideContour(inn.points, hostOuter.points)) {
var area = G.polygonArea(hostOuter.points);
if (bestArea > area) {
bestArea = area;
hostIdx = g;
}
}
}
groups.at(hostIdx).items.push(inn);
}
for (var m = 0; groups.length > m; m++) {
created.push(createPartFromWorldContours(
groups.at(m).items,
part.name + "_" + (m + 1),
part.sourceFile,
part.enabled
));
}
return created;
}
function splitGroupedPart(part) {
var st = window.LaserState;
var app = window.LaserApp;
var G = window.LaserGeom2D;
if (!st || !app || !G || !part) return false;
var worldContours = G.getPartWorldContours(part);
if (2 > worldContours.length) {
setHint("В этой детали только один контур — разделять нечего");
return false;
}
var outersCount = 0;
for (var i = 0; worldContours.length > i; i++) {
var cur = worldContours.at(i);
var depth = 0;
if (cur.closed && cur.points.length >= 3) {
for (var j = 0; worldContours.length > j; j++) {
if (i === j) continue;
var other = worldContours.at(j);
if (other.closed && other.points.length >= 3) {
if (G.isContourInsideContour(cur.points, other.points)) depth++;
}
}
}
if (depth % 2 === 0) outersCount++;
}
if (2 > outersCount && worldContours.length > 30) {
var ok = window.confirm(
"В группе «" + part.name + "» только один общий внешний контур.\n\n" +
"Разобрать все " + worldContours.length + " контуров на отдельные элементы?"
);
if (!ok) return false;
}
app.pushHistory();
var origIdx = st.parts.findIndex(function (p) { return p.id === part.id; });
if (origIdx >= 0) st.parts.splice(origIdx, 1);
var generatedParts = decomposePartToItems(part, 2 > outersCount);
var createdIds = new Array();
for (var n = 0; generatedParts.length > n; n++) {
var item = generatedParts.at(n);
st.parts.push(item);
createdIds.push(item.id);
}
app.markZeroDirty();
app.selectParts(createdIds);
setHint("✂️ Деталь разделена на " + createdIds.length + " отдельных элементов");
return true;
}
function splitSelectedParts() {
var st = window.LaserState;
var app = window.LaserApp;
var G = window.LaserGeom2D;
if (!st || !app || !G || 2 > st.selectedPartIds.length) return false;
var hasComposite = false;
for (var i = 0; st.selectedPartIds.length > i; i++) {
var pid = st.selectedPartIds.at(i);
var p = st.parts.find(function (item) { return item.id === pid; });
if (p && p.contours && p.contours.length > 1) {
hasComposite = true;
break;
}
}
if (!hasComposite) {
setHint("Среди выделенных элементов нет составных групп для разгруппировки");
return false;
}
app.pushHistory();
var selectedSet = {};
for (var s = 0; st.selectedPartIds.length > s; s++) {
selectedSet[st.selectedPartIds.at(s)] = true;
}
var nextParts = new Array();
var nextSelectedIds = new Array();
var splitCount = 0;
for (var k = 0; st.parts.length > k; k++) {
var curPart = st.parts.at(k);
if (!selectedSet[curPart.id]) {
nextParts.push(curPart);
continue;
}
if (curPart.contours && curPart.contours.length > 1) {
var pieces = decomposePartToItems(curPart, false);
splitCount++;
for (var m = 0; pieces.length > m; m++) {
nextParts.push(pieces.at(m));
nextSelectedIds.push(pieces.at(m).id);
}
} else {
nextParts.push(curPart);
nextSelectedIds.push(curPart.id);
}
}
st.parts = nextParts;
app.markZeroDirty();
app.selectParts(nextSelectedIds);
setHint("✂️ Разгруппировано составных элементов: " + splitCount + " (всего выделено: " + nextSelectedIds.length + ")");
return true;
}
function groupSelectedParts() {
var st = window.LaserState;
var app = window.LaserApp;
var G = window.LaserGeom2D;
if (!st || !app || !G || 2 > st.selectedPartIds.length) return false;
var selectedParts = new Array();
for (var i = 0; st.selectedPartIds.length > i; i++) {
var pid = st.selectedPartIds.at(i);
var p = st.parts.find(function (item) { return item.id === pid; });
if (p) selectedParts.push(p);
}
if (2 > selectedParts.length) return false;
var collectedContours = new Array();
for (var j = 0; selectedParts.length > j; j++) {
var wc = G.getPartWorldContours(selectedParts.at(j));
for (var k = 0; wc.length > k; k++) {
collectedContours.push(wc.at(k));
}
}
if (collectedContours.length === 0) return false;
app.pushHistory();
var firstPart = selectedParts.at(0);
var baseTitle = String(firstPart.name || "Группа").replace(/_\d+$/, "");
var groupedPart = createPartFromWorldContours(
collectedContours,
baseTitle + "_гр",
firstPart.sourceFile || "grouped.dxf",
true
);
var idSet = {};
for (var m = 0; selectedParts.length > m; m++) {
idSet[selectedParts.at(m).id] = true;
}
st.parts = st.parts.filter(function (item) { return !idSet[item.id]; });
st.parts.push(groupedPart);
app.markZeroDirty();
app.selectPart(groupedPart.id);
setHint("🔗 Объединено элементов: " + selectedParts.length + " (контуров: " + collectedContours.length + ")");
return true;
}
function replicatePartGrid(part, cols, rows, gapMm) {
var st = window.LaserState;
var app = window.LaserApp;
var G = window.LaserGeom2D;
if (!st || !app || !G || !part) return;
var cCount = Math.max(1, Math.min(30, parseInt(cols, 10) || 1));
var rCount = Math.max(1, Math.min(30, parseInt(rows, 10) || 1));
if (cCount === 1 && rCount === 1) return;
var gap = Math.max(0, Number(gapMm) || 0);
var b = G.getPartWorldBounds(part);
var stepX = b.width + gap;
var stepY = b.height + gap;
app.pushHistory();
var created = new Array(part.id);
for (var r = 0; rCount > r; r++) {
for (var c = 0; cCount > c; c++) {
if (r === 0 && c === 0) continue;
var clone = JSON.parse(JSON.stringify(part));
clone.id = "part_grid_" + splitCounter++;
clone.x = Math.round((part.x + c * stepX) * 10) / 10;
clone.y = Math.round((part.y + r * stepY) * 10) / 10;
st.parts.push(clone);
created.push(clone.id);
}
}
app.markZeroDirty();
app.selectParts(created);
setHint("Создано копий сеткой: " + (created.length - 1));
}
function renderLayersList() {
var container = document.getElementById("layers-list-container");
var st = window.LaserState;
var app = window.LaserApp;
if (!container || !st || !app) return;
container.innerHTML = "";
for (var i = 0; st.layers.length > i; i++) {
(function (layer, index) {
var card = createEl("div", "card-section");
card.style.padding = "6px";
card.style.gap = "5px";
if (st.activeLayerId === layer.id) {
card.style.borderColor = layer.color;
}
var topRow = createEl("div", "");
topRow.style.display = "flex";
topRow.style.alignItems = "center";
topRow.style.gap = "5px";
var chk = document.createElement("input");
chk.type = "checkbox";
chk.checked = Boolean(layer.enabled);
chk.title = "Включить/выключить вывод слоя в G-code";
chk.addEventListener("change", function () {
app.pushHistory();
layer.enabled = chk.checked;
app.saveLayers();
app.notifyViews();
});
var colorInp = document.createElement("input");
colorInp.type = "color";
colorInp.value = layer.color || "#38bdf8";
colorInp.style.width = "22px";
colorInp.style.height = "20px";
colorInp.style.border = "none";
colorInp.style.background = "transparent";
colorInp.style.cursor = "pointer";
colorInp.addEventListener("change", function () {
app.pushHistory();
layer.color = colorInp.value;
app.saveLayers();
app.notifyViews();
});
var nameInp = createEl("input", "dark-input");
nameInp.type = "text";
nameInp.value = layer.name;
nameInp.style.height = "22px";
nameInp.style.flex = "1";
nameInp.style.minWidth = "60px";
nameInp.addEventListener("change", function () {
app.pushHistory();
layer.name = nameInp.value.trim() || "Слой";
app.saveLayers();
app.notifyViews();
});
var btnUp = createEl("button", "mini-btn", "▲");
btnUp.type = "button";
btnUp.disabled = index === 0;
btnUp.title = "Поднять слой выше по очереди";
btnUp.addEventListener("click", function () { app.moveLayer(layer.id, -1); });
var btnDown = createEl("button", "mini-btn", "▼");
btnDown.type = "button";
btnDown.disabled = index === st.layers.length - 1;
btnDown.title = "Опустить слой ниже по очереди";
btnDown.addEventListener("click", function () { app.moveLayer(layer.id, 1); });
var btnDel = createEl("button", "mini-btn", "✕");
btnDel.type = "button";
btnDel.disabled = 1 >= st.layers.length;
btnDel.title = "Удалить слой";
btnDel.addEventListener("click", function () { app.removeLayer(layer.id); });
topRow.appendChild(chk);
topRow.appendChild(colorInp);
topRow.appendChild(nameInp);
topRow.appendChild(btnUp);
topRow.appendChild(btnDown);
topRow.appendChild(btnDel);
var rowParams1 = createEl("div", "form-row-2");
var modeWrap = createEl("div", "field-group");
modeWrap.appendChild(createEl("label", "", "РЕЖИМ"));
var modeSel = createEl("select", "dark-select");
var optCut = createEl("option", "", "Резка");
optCut.value = "cut";
var optEng = createEl("option", "", "Гравировка");
optEng.value = "engrave";
modeSel.appendChild(optCut);
modeSel.appendChild(optEng);
modeSel.value = layer.mode || "cut";
modeSel.addEventListener("change", function () {
app.pushHistory();
layer.mode = modeSel.value;
if (layer.mode === "engrave" && typeof layer.cornerPowerPct !== "number") {
layer.cornerPowerPct = 10;
}
app.saveLayers();
app.notifyViews();
});
modeWrap.appendChild(modeSel);
var speedField = makeNumberField("СКОРОСТЬ (ММ/М)", layer.speed, 10, 10000, 50, function (val) {
app.pushHistory();
layer.speed = val;
app.saveLayers();
app.notifyViews();
});
rowParams1.appendChild(modeWrap);
rowParams1.appendChild(speedField);
var rowParams2 = createEl("div", "");
rowParams2.style.display = "grid";
rowParams2.style.gridTemplateColumns = "1fr 1fr 1fr";
rowParams2.style.gap = "5px";
var powerField = makeNumberField("МОЩН. %", layer.power, 0, 100, 1, function (val) {
app.pushHistory();
layer.power = val;
app.saveLayers();
app.notifyViews();
});
var passesField = makeNumberField("ПРОХОДЫ", layer.passes, 1, 50, 1, function (val) {
app.pushHistory();
layer.passes = Math.round(val);
app.saveLayers();
app.notifyViews();
});
var delayField = makeNumberField("ПАУЗА (С)", layer.passDelay || 0, 0, 60, 0.5, function (val) {
app.pushHistory();
layer.passDelay = val;
app.saveLayers();
app.notifyViews();
});
rowParams2.appendChild(powerField);
rowParams2.appendChild(passesField);
rowParams2.appendChild(delayField);
card.appendChild(topRow);
card.appendChild(rowParams1);
card.appendChild(rowParams2);
if (layer.mode === "engrave") {
var savedCorner = typeof layer.cornerPowerPct === "number" && !isNaN(layer.cornerPowerPct)
? layer.cornerPowerPct
: 10;
var cornerTooltip = "Пониженная мощность луча в начале и конце каждой линии (первые и последние 2 мм контура) в процентах от основной мощности слоя. Помогает избежать пережжённых точек при включении и остановке лазера без рывков в середине контура. 100% — отключить снижение мощности.";
var cornerField = makeNumberField(
"КОМПЕНСАЦИЯ МОЩНОСТИ ПРИ ГРАВИРОВКЕ (%)",
savedCorner,
0,
100,
1,
function (val) {
app.pushHistory();
layer.cornerPowerPct = Math.round(val);
app.saveLayers();
app.notifyViews();
},
cornerTooltip
);
card.appendChild(cornerField);
}
var airRow = createEl("label", "checkbox-row");
var airChk = document.createElement("input");
airChk.type = "checkbox";
airChk.checked = Boolean(layer.airAssist);
airChk.addEventListener("change", function () {
app.pushHistory();
layer.airAssist = airChk.checked;
app.saveLayers();
app.notifyViews();
});
airRow.appendChild(airChk);
airRow.appendChild(createEl("span", "", "Включать обдув (M8) на слое"));
card.appendChild(airRow);
container.appendChild(card);
})(st.layers.at(i), i);
}
}
function renderSelectionInspector() {
var box = document.getElementById("selection-inspector-container");
var st = window.LaserState;
var app = window.LaserApp;
var G = window.LaserGeom2D;
if (!box || !st || !app || !G) return;
box.innerHTML = "";
if (st.selectedContourRefs.length > 0) {
var cCard = createEl("div", "card-section");
var cHead = createEl("div", "section-header");
cHead.appendChild(createEl("span", "step-badge", "КОНТУРЫ"));
cHead.appendChild(createEl("span", "section-title", "Выделено контуров: " + st.selectedContourRefs.length));
cCard.appendChild(cHead);
var lWrap = createEl("div", "field-group");
lWrap.appendChild(createEl("label", "", "НАЗНАЧИТЬ СЛОЙ"));
var lSel = createEl("select", "dark-select");
for (var i = 0; st.layers.length > i; i++) {
var opt = document.createElement("option");
opt.value = st.layers.at(i).id;
opt.textContent = st.layers.at(i).name;
lSel.appendChild(opt);
}
lSel.value = st.activeLayerId;
lSel.addEventListener("change", function () {
app.assignLayerToSelection(lSel.value);
});
lWrap.appendChild(lSel);
cCard.appendChild(lWrap);
box.appendChild(cCard);
return;
}
if (st.selectedPartIds.length === 0) {
box.appendChild(createEl("div", "empty-hint", "Выделите деталь или контур (Ctrl+клик) для настройки позиции, поворота, разгруппировки и тиражирования"));
return;
}
if (st.selectedPartIds.length > 1) {
var mCard = createEl("div", "card-section");
var mHead = createEl("div", "section-header");
mHead.appendChild(createEl("span", "step-badge", "ГРУППА"));
mHead.appendChild(createEl("span", "section-title", "Выделено деталей: " + st.selectedPartIds.length));
mCard.appendChild(mHead);
var btnGroup = createEl("button", "action-btn", "🔗 Группировать в деталь");
btnGroup.type = "button";
btnGroup.style.borderColor = "#38bdf8";
btnGroup.style.color = "#38bdf8";
btnGroup.title = "Объединить все выделенные элементы в одну деталь с сохранением их слоёв";
btnGroup.addEventListener("click", function () {
groupSelectedParts();
});
mCard.appendChild(btnGroup);
var btnSplitMulti = createEl("button", "action-btn", "✂️ Разгруппировать выделенное");
btnSplitMulti.type = "button";
btnSplitMulti.style.borderColor = "#f59e0b";
btnSplitMulti.style.color = "#fcd34d";
btnSplitMulti.title = "Разбить все составные группы среди выделенных деталей на отдельные элементы";
btnSplitMulti.addEventListener("click", function () {
splitSelectedParts();
});
mCard.appendChild(btnSplitMulti);
var alignRow = createEl("div", "form-row-2");
var btnAlignLeft = createEl("button", "action-btn", "⇤ Выровнять по X");
btnAlignLeft.type = "button";
btnAlignLeft.addEventListener("click", function () {
app.pushHistory();
var minX = Infinity;
var selectedObjs = new Array();
for (var i = 0; st.selectedPartIds.length > i; i++) {
var p = st.parts.find(function (item) { return item.id === st.selectedPartIds.at(i); });
if (p) {
selectedObjs.push(p);
if (minX > p.x) minX = p.x;
}
}
for (var j = 0; selectedObjs.length > j; j++) selectedObjs.at(j).x = minX;
app.markZeroDirty();
app.notifyViews();
});
var btnAlignBottom = createEl("button", "action-btn", "⤓ Выровнять по Y");
btnAlignBottom.type = "button";
btnAlignBottom.addEventListener("click", function () {
app.pushHistory();
var minY = Infinity;
var selectedObjs = new Array();
for (var i = 0; st.selectedPartIds.length > i; i++) {
var p = st.parts.find(function (item) { return item.id === st.selectedPartIds.at(i); });
if (p) {
selectedObjs.push(p);
if (minY > p.y) minY = p.y;
}
}
for (var j = 0; selectedObjs.length > j; j++) selectedObjs.at(j).y = minY;
app.markZeroDirty();
app.notifyViews();
});
alignRow.appendChild(btnAlignLeft);
alignRow.appendChild(btnAlignBottom);
mCard.appendChild(alignRow);
box.appendChild(mCard);
return;
}
var part = st.parts.find(function (p) { return p.id === st.selectedPartIds.at(0); });
if (!part) return;
var pCard = createEl("div", "card-section");
var pHead = createEl("div", "section-header");
pHead.appendChild(createEl("span", "step-badge", "ДЕТАЛЬ"));
pHead.appendChild(createEl("span", "section-title", part.name));
pCard.appendChild(pHead);
var bounds = G.getPartWorldBounds(part);
var sizeInfo = createEl("div", "layers-hint", "Габариты: " + (Math.round(bounds.width * 10) / 10) + " × " + (Math.round(bounds.height * 10) / 10) + " мм | Контуров: " + (part.contours ? part.contours.length : 0));
pCard.appendChild(sizeInfo);
if (part.contours && part.contours.length > 1) {
var btnSplit = createEl("button", "action-btn", "✂️ Разгруппировать деталь");
btnSplit.type = "button";
btnSplit.style.borderColor = "#38bdf8";
btnSplit.style.color = "#38bdf8";
btnSplit.title = "Разделить сгруппированный DXF на отдельные детали или контуры";
btnSplit.addEventListener("click", function () {
splitGroupedPart(part);
});
pCard.appendChild(btnSplit);
}
var xyRow = createEl("div", "form-row-2");
xyRow.appendChild(makeNumberField("ПОЗИЦИЯ X (ММ)", part.x, -1000, 3000, 1, function (val) {
app.pushHistory();
part.x = Math.round(val * 10) / 10;
app.markZeroDirty();
app.notifyViews();
}));
xyRow.appendChild(makeNumberField("ПОЗИЦИЯ Y (ММ)", part.y, -1000, 3000, 1, function (val) {
app.pushHistory();
part.y = Math.round(val * 10) / 10;
app.markZeroDirty();
app.notifyViews();
}));
pCard.appendChild(xyRow);
var rotRow = createEl("div", "form-row-2");
rotRow.appendChild(makeNumberField("ПОВОРОТ (°)", part.rotation || 0, -360, 360, 15, function (val) {
app.pushHistory();
part.rotation = val % 360;
app.markZeroDirty();
app.notifyViews();
}));
var rotBtnsWrap = createEl("div", "field-group");
rotBtnsWrap.appendChild(createEl("label", "", "БЫСТРЫЙ ПОВОРОТ"));
var rotBtns = createEl("div", "");
rotBtns.style.display = "flex";
rotBtns.style.gap = "4px";
var btnRot90 = createEl("button", "mini-btn", "↻ 90°");
btnRot90.type = "button";
btnRot90.style.flex = "1";
btnRot90.style.height = "25px";
btnRot90.addEventListener("click", function () {
app.pushHistory();
part.rotation = ((part.rotation || 0) + 90) % 360;
app.markZeroDirty();
app.notifyViews();
});
var btnFlipX = createEl("button", "mini-btn", "⇄ X");
btnFlipX.type = "button";
btnFlipX.style.height = "25px";
btnFlipX.addEventListener("click", function () {
app.pushHistory();
part.flipX = !part.flipX;
app.markZeroDirty();
app.notifyViews();
});
var btnFlipY = createEl("button", "mini-btn", "⇅ Y");
btnFlipY.type = "button";
btnFlipY.style.height = "25px";
btnFlipY.addEventListener("click", function () {
app.pushHistory();
part.flipY = !part.flipY;
app.markZeroDirty();
app.notifyViews();
});
rotBtns.appendChild(btnRot90);
rotBtns.appendChild(btnFlipX);
rotBtns.appendChild(btnFlipY);
rotBtnsWrap.appendChild(rotBtns);
rotRow.appendChild(rotBtnsWrap);
pCard.appendChild(rotRow);
var gridTitle = createEl("div", "layers-hint", "Тиражирование сеткой:");
gridTitle.style.marginTop = "4px";
pCard.appendChild(gridTitle);
var gridRow = createEl("div", "");
gridRow.style.display = "grid";
gridRow.style.gridTemplateColumns = "1fr 1fr 1fr";
gridRow.style.gap = "5px";
var colsVal = 2;
var rowsVal = 1;
var gapVal = 4;
gridRow.appendChild(makeNumberField("СТОЛБЦЫ", colsVal, 1, 30, 1, function (v) { colsVal = v; }));
gridRow.appendChild(makeNumberField("СТРОКИ", rowsVal, 1, 30, 1, function (v) { rowsVal = v; }));
gridRow.appendChild(makeNumberField("ЗАЗОР ММ", gapVal, 0, 200, 1, function (v) { gapVal = v; }));
pCard.appendChild(gridRow);
var btnReplicate = createEl("button", "action-btn", "⊞ Размножить сеткой");
btnReplicate.type = "button";
btnReplicate.addEventListener("click", function () {
replicatePartGrid(part, colsVal, rowsVal, gapVal);
});
pCard.appendChild(btnReplicate);
box.appendChild(pCard);
}
function refresh() {
renderLayersList();
renderSelectionInspector();
}
function init() {
refresh();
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
window.LaserInspector = {
init: safeInit,
refresh: refresh,
splitGroupedPart: splitGroupedPart,
splitSelectedParts: splitSelectedParts,
groupSelectedParts: groupSelectedParts
};
})();
