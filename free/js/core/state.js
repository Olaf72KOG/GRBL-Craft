(function () {
"use strict";
var nextPartNum = 1;
var STORAGE_STOCK_KEY = "laserflow_stock_v2";
var STORAGE_MACHINE_KEY = "laserflow_machine_v1";
var STORAGE_LAYERS_KEY = "laserflow_layers_v2";
var MAX_UNDO_STEPS = 40;
var LAYER_COLORS = [
"#38bdf8", "#ef4444", "#f59e0b", "#10b981",
"#a855f7", "#ec4899", "#14b8a6", "#eab308"
];
function createDefaultLayers() {
return [
{
id: "layer_1",
name: "Вырез внутр.",
color: "#38bdf8",
mode: "cut",
enabled: true,
speed: 600,
power: 80,
passes: 2,
passDelay: 0,
airAssist: true
},
{
id: "layer_2",
name: "Контур внешн.",
color: "#ef4444",
mode: "cut",
enabled: true,
speed: 500,
power: 90,
passes: 2,
passDelay: 0,
airAssist: true
},
{
id: "layer_3",
name: "Гравировка",
color: "#f59e0b",
mode: "engrave",
enabled: true,
speed: 2400,
power: 25,
passes: 1,
passDelay: 0,
airAssist: false
}
];
}
function computeNextLayerNum(layers) {
var maxNum = 0;
for (var i = 0; layers.length > i; i++) {
var m = String(layers[i].id || "").match(/(\d+)$/);
if (m) {
var val = parseInt(m[1], 10);
if (val > maxNum) maxNum = val;
}
}
return maxNum + 1;
}
function loadSavedStock() {
try {
var raw = localStorage.getItem(STORAGE_STOCK_KEY);
if (raw) {
var p = JSON.parse(raw);
return {
stockWidth: Math.max(20, Math.min(3000, Number(p.stockWidth) || 380)),
stockHeight: Math.max(20, Math.min(3000, Number(p.stockHeight) || 380)),
marginX: Math.max(0, Math.min(200, Number(p.marginX) >= 0 ? Number(p.marginX) : 3)),
marginY: Math.max(0, Math.min(200, Number(p.marginY) >= 0 ? Number(p.marginY) : 3))
};
}
} catch (e) {}
return { stockWidth: 380, stockHeight: 380, marginX: 3, marginY: 3 };
}
function loadSavedMachinePrefs() {
try {
var raw = localStorage.getItem(STORAGE_MACHINE_KEY);
if (raw) {
var p = JSON.parse(raw);
return {
machineWidth: Math.max(50, Math.min(3000, Number(p.machineWidth) || 380)),
machineHeight: Math.max(50, Math.min(3000, Number(p.machineHeight) || 380)),
laserMode: p.laserMode === "M4" ? "M4" : "M3"
};
}
} catch (e) {}
return { machineWidth: 380, machineHeight: 380, laserMode: "M3" };
}
function loadSavedLayers() {
try {
var raw = localStorage.getItem(STORAGE_LAYERS_KEY);
if (raw) {
var arr = JSON.parse(raw);
if (Array.isArray(arr) && arr.length > 0) return arr;
}
} catch (e) {}
return createDefaultLayers();
}
var initialStock = loadSavedStock();
var initialMachine = loadSavedMachinePrefs();
var initialLayers = loadSavedLayers();
var nextLayerNum = computeNextLayerNum(initialLayers);
window.LaserState = {
stockWidth: initialStock.stockWidth,
stockHeight: initialStock.stockHeight,
marginX: initialStock.marginX,
marginY: initialStock.marginY,
machineWidth: initialMachine.machineWidth,
machineHeight: initialMachine.machineHeight,
laserMode: initialMachine.laserMode,
layers: initialLayers,
activeLayerId: initialLayers[0] ? initialLayers[0].id : "layer_1",
parts: [],
selectedPartIds: [],
selectedContourRefs: [],
showCutPreview: false,
lastGeneratedGcode: "",
undoStack: [],
machine: {
connected: false,
status: "Disconnected",
x: 0,
y: 0,
isZeroSet: false,
aimOn: false,
grblSettings: {
"$30": "1000.000",
"$31": "0.000",
"$32": "1",
"$110": "5000.000",
"$111": "5000.000",
"$120": "200.000",
"$121": "200.000",
"$130": "380.000",
"$131": "380.000"
}
}
};
function saveStockSettings() {
try {
localStorage.setItem(STORAGE_STOCK_KEY, JSON.stringify({
stockWidth: window.LaserState.stockWidth,
stockHeight: window.LaserState.stockHeight,
marginX: window.LaserState.marginX,
marginY: window.LaserState.marginY
}));
} catch (e) {}
}
function saveMachinePrefs() {
try {
localStorage.setItem(STORAGE_MACHINE_KEY, JSON.stringify({
machineWidth: window.LaserState.machineWidth,
machineHeight: window.LaserState.machineHeight,
laserMode: window.LaserState.laserMode
}));
} catch (e) {}
}
function saveLayers() {
try {
localStorage.setItem(STORAGE_LAYERS_KEY, JSON.stringify(window.LaserState.layers));
} catch (e) {}
}
function syncUndoButton() {
var btn = document.getElementById("btn-undo");
if (btn) btn.disabled = window.LaserState.undoStack.length === 0;
}
function pushHistory() {
var snapshot = JSON.stringify({
parts: window.LaserState.parts,
layers: window.LaserState.layers,
activeLayerId: window.LaserState.activeLayerId
});
var stack = window.LaserState.undoStack;
if (stack.length > 0 && stack[stack.length - 1] === snapshot) return;
stack.push(snapshot);
if (stack.length > MAX_UNDO_STEPS) stack.shift();
syncUndoButton();
}
function undo() {
var stack = window.LaserState.undoStack;
if (stack.length === 0) return false;
var raw = stack.pop();
try {
var data = JSON.parse(raw);
window.LaserState.parts = data.parts || [];
window.LaserState.layers = data.layers || createDefaultLayers();
window.LaserState.activeLayerId = data.activeLayerId || "layer_1";
window.LaserState.selectedPartIds = [];
window.LaserState.selectedContourRefs = [];
saveLayers();
markZeroDirty();
syncUndoButton();
notifyViews();
return true;
} catch (e) {
return false;
}
}
function markZeroDirty() {
window.LaserState.machine.isZeroSet = false;
if (window.LaserJogPanel && typeof window.LaserJogPanel.syncZeroIndicator === "function") {
window.LaserJogPanel.syncZeroIndicator();
}
}
function notifyViews() {
if (window.LaserCanvas && typeof window.LaserCanvas.render === "function") {
window.LaserCanvas.render();
}
if (window.LaserUI && typeof window.LaserUI.refreshAll === "function") {
window.LaserUI.refreshAll();
}
if (window.LaserInspector && typeof window.LaserInspector.refresh === "function") {
window.LaserInspector.refresh();
}
}
function applyLayerToCurrentSelection(layerId) {
var st = window.LaserState;
var hasContours = st.selectedContourRefs.length > 0;
var hasParts = st.selectedPartIds.length > 0;
if (!hasContours && !hasParts) return false;
if (hasContours) {
for (var i = 0; st.selectedContourRefs.length > i; i++) {
var ref = st.selectedContourRefs[i];
var part = st.parts.find(function (p) { return p.id === ref.partId; });
if (!part) continue;
var cnt = (part.contours || []).find(function (c) { return c.id === ref.contourId; });
if (cnt) cnt.layerId = layerId;
}
} else {
for (var j = 0; st.selectedPartIds.length > j; j++) {
var pObj = st.parts.find(function (p) { return p.id === st.selectedPartIds[j]; });
if (!pObj) continue;
var cs = pObj.contours || [];
for (var k = 0; cs.length > k; k++) cs[k].layerId = layerId;
}
}
return true;
}
function buildContoursFromParsed(parsedDxf) {
if (Array.isArray(parsedDxf.contours) && parsedDxf.contours.length > 0) {
return parsedDxf.contours.map(function (c, idx) {
return {
id: c.id || ("c_" + (idx + 1)),
layerId: c.layerId || (c.isOuter ? "layer_2" : "layer_1"),
closed: c.closed !== false,
points: c.points || []
};
});
}
var list = [];
var cNum = 1;
var innerArr = parsedDxf.inner || [];
for (var i = 0; innerArr.length > i; i++) {
list.push({ id: "c_" + cNum++, layerId: "layer_1", closed: true, points: innerArr[i] });
}
var outerArr = parsedDxf.outer || [];
for (var j = 0; outerArr.length > j; j++) {
list.push({ id: "c_" + cNum++, layerId: "layer_2", closed: true, points: outerArr[j] });
}
return list;
}
window.LaserApp = {
pushHistory: pushHistory,
undo: undo,
saveLayers: saveLayers,
markZeroDirty: markZeroDirty,
notifyViews: notifyViews,
setStockAndMargins: function (width, height, marginX, marginY) {
var st = window.LaserState;
if (width !== undefined) st.stockWidth = Math.max(20, Math.min(3000, Number(width) || 380));
if (height !== undefined) st.stockHeight = Math.max(20, Math.min(3000, Number(height) || 380));
if (marginX !== undefined) st.marginX = Math.max(0, Math.min(200, Number(marginX) >= 0 ? Number(marginX) : 3));
if (marginY !== undefined) st.marginY = Math.max(0, Math.min(200, Number(marginY) >= 0 ? Number(marginY) : 3));
saveStockSettings();
notifyViews();
},
setMachineBedSize: function (width, height) {
var st = window.LaserState;
if (width !== undefined) st.machineWidth = Math.max(50, Math.min(3000, Number(width) || 380));
if (height !== undefined) st.machineHeight = Math.max(50, Math.min(3000, Number(height) || 380));
saveMachinePrefs();
notifyViews();
},
setLaserMode: function (mode) {
window.LaserState.laserMode = mode === "M4" ? "M4" : "M3";
saveMachinePrefs();
notifyViews();
},
getLayerById: function (layerId) {
var layers = window.LaserState.layers;
for (var i = 0; layers.length > i; i++) {
if (layers[i].id === layerId) return layers[i];
}
return layers[0] || null;
},
addLayer: function (mode) {
pushHistory();
var layers = window.LaserState.layers;
var idx = layers.length;
var color = LAYER_COLORS[idx % LAYER_COLORS.length];
var isEngrave = mode === "engrave";
var num = nextLayerNum++;
var newLayer = {
id: "layer_" + num,
name: isEngrave ? "Гравировка " + (idx + 1) : "Резка " + (idx + 1),
color: color,
mode: isEngrave ? "engrave" : "cut",
enabled: true,
speed: isEngrave ? 2400 : 600,
power: isEngrave ? 25 : 85,
passes: isEngrave ? 1 : 2,
passDelay: 0,
airAssist: !isEngrave
};
layers.push(newLayer);
window.LaserState.activeLayerId = newLayer.id;
applyLayerToCurrentSelection(newLayer.id);
saveLayers();
notifyViews();
return newLayer;
},
moveLayer: function (layerId, delta) {
var layers = window.LaserState.layers;
var idx = layers.findIndex(function (l) { return l.id === layerId; });
if (0 > idx) return;
var target = idx + delta;
if (0 > target || target >= layers.length) return;
pushHistory();
var item = layers.splice(idx, 1)[0];
layers.splice(target, 0, item);
saveLayers();
notifyViews();
},
removeLayer: function (layerId) {
var layers = window.LaserState.layers;
if (1 >= layers.length) return false;
var idx = layers.findIndex(function (l) { return l.id === layerId; });
if (0 > idx) return false;
pushHistory();
layers.splice(idx, 1);
var fallbackId = layers[0].id;
if (window.LaserState.activeLayerId === layerId) {
window.LaserState.activeLayerId = fallbackId;
}
var parts = window.LaserState.parts;
for (var i = 0; parts.length > i; i++) {
var cs = parts[i].contours || [];
for (var j = 0; cs.length > j; j++) {
if (cs[j].layerId === layerId) cs[j].layerId = fallbackId;
}
}
saveLayers();
notifyViews();
return true;
},
resetLayers: function () {
pushHistory();
var defLayers = createDefaultLayers();
window.LaserState.layers = defLayers;
window.LaserState.activeLayerId = defLayers[0].id;
nextLayerNum = computeNextLayerNum(defLayers);
var parts = window.LaserState.parts;
for (var i = 0; parts.length > i; i++) {
var cs = parts[i].contours || [];
for (var j = 0; cs.length > j; j++) {
if (!this.getLayerById(cs[j].layerId)) {
cs[j].layerId = defLayers[0].id;
}
}
}
saveLayers();
notifyViews();
},
assignLayerToSelection: function (layerId) {
var st = window.LaserState;
st.activeLayerId = layerId;
var hasContours = st.selectedContourRefs.length > 0;
var hasParts = st.selectedPartIds.length > 0;
if (!hasContours && !hasParts) {
notifyViews();
return;
}
pushHistory();
applyLayerToCurrentSelection(layerId);
notifyViews();
},
addDxfPart: function (parsedDxf, posX, posY, skipHistory) {
if (!parsedDxf) return null;
if (!skipHistory) pushHistory();
var st = window.LaserState;
var id = "part_" + nextPartNum++;
var baseName = String(parsedDxf.fileName || "detail.dxf").replace(/.dxf$/i, "");
var defX = posX !== undefined ? posX : (parsedDxf.startX !== undefined ? parsedDxf.startX : st.marginX + 2);
var defY = posY !== undefined ? posY : (parsedDxf.startY !== undefined ? parsedDxf.startY : st.marginY + 2);
var partObj = {
id: id,
name: baseName,
sourceFile: parsedDxf.fileName || "detail.dxf",
enabled: true,
x: Math.round(defX * 10) / 10,
y: Math.round(defY * 10) / 10,
rotation: 0,
flipX: false,
flipY: false,
baseWidth: Number(parsedDxf.width) || 50,
baseHeight: Number(parsedDxf.height) || 50,
contours: buildContoursFromParsed(parsedDxf)
};
st.parts.push(partObj);
markZeroDirty();
this.selectPart(id);
return partObj;
},
selectPart: function (partId) {
window.LaserState.selectedContourRefs = [];
window.LaserState.selectedPartIds = partId ? [partId] : [];
notifyViews();
},
selectParts: function (partIds) {
window.LaserState.selectedContourRefs = [];
window.LaserState.selectedPartIds = Array.isArray(partIds) ? partIds.slice() : [];
notifyViews();
},
togglePartSelection: function (partId) {
window.LaserState.selectedContourRefs = [];
var list = window.LaserState.selectedPartIds;
var idx = list.indexOf(partId);
if (idx >= 0) list.splice(idx, 1);
else list.push(partId);
notifyViews();
},
selectContour: function (partId, contourId, append) {
var st = window.LaserState;
st.selectedPartIds = [];
if (!append) st.selectedContourRefs = [];
var exists = st.selectedContourRefs.some(function (r) {
return r.partId === partId && r.contourId === contourId;
});
if (!exists) st.selectedContourRefs.push({ partId: partId, contourId: contourId });
notifyViews();
},
isPartSelected: function (partId) {
return window.LaserState.selectedPartIds.indexOf(partId) >= 0;
},
deleteSelected: function () {
var st = window.LaserState;
if (st.selectedContourRefs.length > 0) {
pushHistory();
for (var i = 0; st.selectedContourRefs.length > i; i++) {
var ref = st.selectedContourRefs[i];
var part = st.parts.find(function (p) { return p.id === ref.partId; });
if (part && part.contours) {
part.contours = part.contours.filter(function (c) { return c.id !== ref.contourId; });
}
}
st.parts = st.parts.filter(function (p) { return p.contours && p.contours.length > 0; });
st.selectedContourRefs = [];
markZeroDirty();
notifyViews();
return;
}
var sel = st.selectedPartIds || [];
if (sel.length === 0) return;
pushHistory();
st.parts = st.parts.filter(function (p) { return sel.indexOf(p.id) === -1; });
markZeroDirty();
this.selectPart(null);
},
duplicateSelected: function () {
var sel = window.LaserState.selectedPartIds || [];
if (sel.length === 0) return false;
pushHistory();
var created = [];
for (var i = 0; sel.length > i; i++) {
var orig = window.LaserState.parts.find(function (p) { return p.id === sel[i]; });
if (!orig) continue;
var clone = JSON.parse(JSON.stringify(orig));
clone.id = "part_" + nextPartNum++;
clone.x = Math.round((orig.x + 10) * 10) / 10;
clone.y = Math.round((orig.y + 10) * 10) / 10;
window.LaserState.parts.push(clone);
created.push(clone.id);
}
markZeroDirty();
this.selectParts(created);
return true;
},
newProject: function () {
if (window.LaserState.parts.length > 0) pushHistory();
window.LaserState.parts = [];
window.LaserState.selectedPartIds = [];
window.LaserState.selectedContourRefs = [];
window.LaserState.lastGeneratedGcode = "";
nextPartNum = 1;
markZeroDirty();
notifyViews();
}
};
})();
