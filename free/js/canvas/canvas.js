(function () {
"use strict";
var view = {
zoom: 1.5,
panX: 40,
panY: 420
};
var dragMode = null;
var startClient = { x: 0, y: 0 };
var startPan = { x: 0, y: 0 };
var startWorld = { x: 0, y: 0 };
var marqueeStart = null;
var marqueeCurrent = null;
var initialPartPositions = {};
var hasMovedParts = false;
var historySavedForDrag = false;
function getSvgElement() {
return document.getElementById("editor-svg");
}
function clientToSvg(clientX, clientY) {
var svg = getSvgElement();
if (!svg) return { x: 0, y: 0 };
var rect = svg.getBoundingClientRect();
return {
x: clientX - rect.left,
y: clientY - rect.top
};
}
function screenToWorld(sx, sy) {
return {
x: (sx - view.panX) / view.zoom,
y: (view.panY - sy) / view.zoom
};
}
function updateStatusZoomAndCoords(worldPt) {
var zEl = document.getElementById("status-zoom");
if (zEl) {
zEl.textContent = "Масштаб: " + Math.round(view.zoom * 100) + "%";
}
if (worldPt) {
var cEl = document.getElementById("status-coords");
if (cEl) {
cEl.textContent = "X: " + worldPt.x.toFixed(1) + " мм, Y: " + worldPt.y.toFixed(1) + " мм";
}
}
}
function render() {
if (!window.LaserRender) return;
var marqueeRect = null;
if (dragMode === "marquee" && marqueeStart && marqueeCurrent) {
marqueeRect = {
x: Math.min(marqueeStart.x, marqueeCurrent.x),
y: Math.min(marqueeStart.y, marqueeCurrent.y),
width: Math.abs(marqueeCurrent.x - marqueeStart.x),
height: Math.abs(marqueeCurrent.y - marqueeStart.y)
};
}
window.LaserRender.drawScene(view, marqueeRect);
updateStatusZoomAndCoords(null);
}
function zoomToFit() {
var svg = getSvgElement();
var st = window.LaserState;
if (!svg || !st) return;
var rect = svg.getBoundingClientRect();
var vw = Math.max(100, rect.width);
var vh = Math.max(100, rect.height);
var pad = 42;
var sw = Math.max(20, Number(st.stockWidth) || 380);
var sh = Math.max(20, Number(st.stockHeight) || 380);
var zx = (vw - pad * 2) / sw;
var zy = (vh - pad * 2) / sh;
view.zoom = Math.max(0.15, Math.min(25, Math.min(zx, zy)));
var contentW = sw * view.zoom;
var contentH = sh * view.zoom;
view.panX = (vw - contentW) * 0.5;
view.panY = (vh + contentH) * 0.5;
render();
}
function handleWheel(e) {
e.preventDefault();
var sp = clientToSvg(e.clientX, e.clientY);
var worldBefore = screenToWorld(sp.x, sp.y);
var factor = e.deltaY > 0 ? 0.88 : 1.14;
var nextZoom = Math.max(0.15, Math.min(40, view.zoom * factor));
view.zoom = nextZoom;
view.panX = sp.x - worldBefore.x * view.zoom;
view.panY = sp.y + worldBefore.y * view.zoom;
render();
updateStatusZoomAndCoords(worldBefore);
}
function findHitTarget(targetEl) {
var node = targetEl;
var svg = getSvgElement();
while (node && node !== svg) {
var partId = node.getAttribute ? node.getAttribute("data-part-id") : null;
var contourId = node.getAttribute ? node.getAttribute("data-contour-id") : null;
if (partId) {
return { partId: partId, contourId: contourId || null };
}
node = node.parentNode;
}
return null;
}
function snapshotSelectedPositions() {
var st = window.LaserState;
initialPartPositions = {};
if (!st) return;
for (var i = 0; st.selectedPartIds.length > i; i++) {
var pid = st.selectedPartIds[i];
var part = st.parts.find(function (p) { return p.id === pid; });
if (part) {
initialPartPositions[pid] = { x: part.x, y: part.y };
}
}
}
function handleMouseDown(e) {
var st = window.LaserState;
var app = window.LaserApp;
if (!st || !app) return;
var sp = clientToSvg(e.clientX, e.clientY);
if (e.button === 1 || e.button === 2) {
e.preventDefault();
dragMode = "pan";
startClient = { x: e.clientX, y: e.clientY };
startPan = { x: view.panX, y: view.panY };
return;
}
if (e.button !== 0) return;
var hit = findHitTarget(e.target);
if (hit && hit.partId) {
if (e.ctrlKey && hit.contourId) {
app.selectContour(hit.partId, hit.contourId, e.shiftKey);
return;
}
if (e.shiftKey) {
app.togglePartSelection(hit.partId);
} else if (!app.isPartSelected(hit.partId)) {
app.selectPart(hit.partId);
}
if (st.selectedPartIds.length > 0) {
dragMode = "move";
startWorld = screenToWorld(sp.x, sp.y);
snapshotSelectedPositions();
hasMovedParts = false;
historySavedForDrag = false;
}
} else {
if (!e.shiftKey) {
app.selectPart(null);
}
dragMode = "marquee";
marqueeStart = { x: sp.x, y: sp.y };
marqueeCurrent = { x: sp.x, y: sp.y };
render();
}
}
function handleMouseMove(e) {
var sp = clientToSvg(e.clientX, e.clientY);
var wp = screenToWorld(sp.x, sp.y);
updateStatusZoomAndCoords(wp);
if (!dragMode) return;
if (dragMode === "pan") {
view.panX = startPan.x + (e.clientX - startClient.x);
view.panY = startPan.y + (e.clientY - startClient.y);
render();
return;
}
if (dragMode === "move") {
var st = window.LaserState;
var app = window.LaserApp;
if (!st || !app) return;
var rawDx = wp.x - startWorld.x;
var rawDy = wp.y - startWorld.y;
var snapStep = e.altKey ? 0.1 : 1.0;
var snappedDx = Math.round(rawDx / snapStep) * snapStep;
var snappedDy = Math.round(rawDy / snapStep) * snapStep;
if (Math.abs(snappedDx) > 1e-5 || Math.abs(snappedDy) > 1e-5) {
if (!historySavedForDrag) {
app.pushHistory();
historySavedForDrag = true;
}
hasMovedParts = true;
}
for (var i = 0; st.selectedPartIds.length > i; i++) {
var pid = st.selectedPartIds[i];
var initPos = initialPartPositions[pid];
var part = st.parts.find(function (p) { return p.id === pid; });
if (part && initPos) {
part.x = Math.round((initPos.x + snappedDx) * 10) / 10;
part.y = Math.round((initPos.y + snappedDy) * 10) / 10;
}
}
render();
return;
}
if (dragMode === "marquee") {
marqueeCurrent = { x: sp.x, y: sp.y };
render();
}
}
function finishMarqueeSelection(append) {
var st = window.LaserState;
var app = window.LaserApp;
var G = window.LaserGeom2D;
if (!st || !app || !G || !marqueeStart || !marqueeCurrent) return;
var w1 = screenToWorld(marqueeStart.x, marqueeStart.y);
var w2 = screenToWorld(marqueeCurrent.x, marqueeCurrent.y);
var minX = Math.min(w1.x, w2.x);
var maxX = Math.max(w1.x, w2.x);
var minY = Math.min(w1.y, w2.y);
var maxY = Math.max(w1.y, w2.y);
if (1 > (maxX - minX) && 1 > (maxY - minY)) return;
var picked = append ? st.selectedPartIds.slice() : [];
for (var i = 0; st.parts.length > i; i++) {
var part = st.parts[i];
var b = G.getPartWorldBounds(part);
var intersects = !(minX > b.maxX || b.minX > maxX || minY > b.maxY || b.minY > maxY);
if (intersects && picked.indexOf(part.id) === -1) {
picked.push(part.id);
}
}
app.selectParts(picked);
}
function handleMouseUp(e) {
if (!dragMode) return;
var finishedMode = dragMode;
dragMode = null;
if (finishedMode === "move" && hasMovedParts && window.LaserApp) {
window.LaserApp.markZeroDirty();
window.LaserApp.notifyViews();
} else if (finishedMode === "marquee") {
finishMarqueeSelection(e.shiftKey);
marqueeStart = null;
marqueeCurrent = null;
render();
}
}
function nudgeSelectedParts(dx, dy) {
var st = window.LaserState;
var app = window.LaserApp;
if (!st || !app || st.selectedPartIds.length === 0) return false;
app.pushHistory();
for (var i = 0; st.selectedPartIds.length > i; i++) {
var pid = st.selectedPartIds[i];
var part = st.parts.find(function (p) { return p.id === pid; });
if (part) {
part.x = Math.round((part.x + dx) * 10) / 10;
part.y = Math.round((part.y + dy) * 10) / 10;
}
}
app.markZeroDirty();
app.notifyViews();
return true;
}
function handleKeyDown(e) {
var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : "";
if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
var step = e.altKey ? 0.1 : (e.shiftKey ? 10 : 1);
if (e.key === "ArrowLeft") {
if (nudgeSelectedParts(-step, 0)) e.preventDefault();
} else if (e.key === "ArrowRight") {
if (nudgeSelectedParts(step, 0)) e.preventDefault();
} else if (e.key === "ArrowUp") {
if (nudgeSelectedParts(0, step)) e.preventDefault();
} else if (e.key === "ArrowDown") {
if (nudgeSelectedParts(0, -step)) e.preventDefault();
}
}
function init() {
var wrapper = document.getElementById("canvas-wrapper");
if (!wrapper) return;
wrapper.addEventListener("wheel", handleWheel, { passive: false });
wrapper.addEventListener("mousedown", handleMouseDown);
wrapper.addEventListener("contextmenu", function (e) { e.preventDefault(); });
window.addEventListener("mousemove", handleMouseMove);
window.addEventListener("mouseup", handleMouseUp);
window.addEventListener("keydown", handleKeyDown);
window.addEventListener("resize", render);
var btnFit = document.getElementById("btn-zoom-reset");
if (btnFit) {
btnFit.addEventListener("click", zoomToFit);
}
setTimeout(zoomToFit, 30);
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
window.LaserCanvas = {
init: safeInit,
render: render,
zoomToFit: zoomToFit
};
})();
