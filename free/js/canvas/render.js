(function () {
"use strict";
var SVG_NS = "http:/" + "/www.w3.org" + "/2000/svg";
var layersReady = false;
var layerRefs = {};
function createSvgEl(tag, attrs) {
var el = document.createElementNS(SVG_NS, tag);
if (attrs) {
var keys = Object.keys(attrs);
for (var i = 0; keys.length > i; i++) {
var k = keys.at(i);
el.setAttribute(k, String(attrs[k]));
}
}
return el;
}
function ensureSvgStructure() {
var svg = document.getElementById("editor-svg");
if (!svg) return null;
if (layersReady && layerRefs.root === svg) return layerRefs;
svg.innerHTML = "";
var defs = createSvgEl("defs");
var arrowMarker = createSvgEl("marker", {
id: "rapid-arrow",
markerWidth: "7",
markerHeight: "7",
refX: "6",
refY: "3.5",
orient: "auto",
markerUnits: "strokeWidth"
});
arrowMarker.appendChild(createSvgEl("path", {
d: "M0,1 L6,3.5 L0,6 Z",
fill: "#94a3b8"
}));
defs.appendChild(arrowMarker);
svg.appendChild(defs);
var gStock = createSvgEl("g", { id: "svg-layer-stock" });
var gParts = createSvgEl("g", { id: "svg-layer-parts" });
var gPreview = createSvgEl("g", { id: "svg-layer-preview" });
var gOverlay = createSvgEl("g", { id: "svg-layer-overlay" });
svg.appendChild(gStock);
svg.appendChild(gParts);
svg.appendChild(gPreview);
svg.appendChild(gOverlay);
layerRefs = {
root: svg,
stock: gStock,
parts: gParts,
preview: gPreview,
overlay: gOverlay
};
layersReady = true;
return layerRefs;
}
function worldToScreen(wx, wy, view) {
return {
x: view.panX + wx * view.zoom,
y: view.panY - wy * view.zoom
};
}
function pointsToPathD(pts, closed, view) {
if (!pts || 2 > pts.length) return "";
var segs = new Array();
for (var i = 0; pts.length > i; i++) {
var pt = pts.at(i);
var sp = worldToScreen(pt.x, pt.y, view);
segs.push((i === 0 ? "M" : "L") + sp.x.toFixed(2) + " " + sp.y.toFixed(2));
}
if (closed) segs.push("Z");
return segs.join(" ");
}
function renderStockAndGrid(gStock, st, view) {
gStock.innerHTML = "";
var w = st.stockWidth;
var h = st.stockHeight;
var mx = st.marginX;
var my = st.marginY;
var p00 = worldToScreen(0, 0, view);
var pWH = worldToScreen(w, h, view);
var rectX = p00.x;
var rectY = pWH.y;
var rectW = Math.max(1, pWH.x - p00.x);
var rectH = Math.max(1, p00.y - pWH.y);
gStock.appendChild(createSvgEl("rect", {
x: rectX.toFixed(1),
y: rectY.toFixed(1),
width: rectW.toFixed(1),
height: rectH.toFixed(1),
fill: "#131c2e",
stroke: "#475569",
"stroke-width": "1.5"
}));
var step = 10;
if (1.2 > view.zoom) step = 50;
else if (2.5 > view.zoom) step = 20;
for (var gx = step; w > gx; gx += step) {
var sx = worldToScreen(gx, 0, view).x;
var isMajor = gx % 50 === 0;
gStock.appendChild(createSvgEl("line", {
x1: sx.toFixed(1),
y1: rectY.toFixed(1),
x2: sx.toFixed(1),
y2: p00.y.toFixed(1),
stroke: isMajor ? "#263449" : "#1b263b",
"stroke-width": isMajor ? "1" : "0.7"
}));
}
for (var gy = step; h > gy; gy += step) {
var sy = worldToScreen(0, gy, view).y;
var isMajorY = gy % 50 === 0;
gStock.appendChild(createSvgEl("line", {
x1: rectX.toFixed(1),
y1: sy.toFixed(1),
x2: pWH.x.toFixed(1),
y2: sy.toFixed(1),
stroke: isMajorY ? "#263449" : "#1b263b",
"stroke-width": isMajorY ? "1" : "0.7"
}));
}
if (w > mx * 2 && h > my * 2) {
var m00 = worldToScreen(mx, my, view);
var mWH = worldToScreen(w - mx, h - my, view);
gStock.appendChild(createSvgEl("rect", {
x: m00.x.toFixed(1),
y: mWH.y.toFixed(1),
width: Math.max(1, mWH.x - m00.x).toFixed(1),
height: Math.max(1, m00.y - mWH.y).toFixed(1),
fill: "none",
stroke: "#10b981",
"stroke-width": "1",
"stroke-dasharray": "5 4",
opacity: "0.65"
}));
}
gStock.appendChild(createSvgEl("line", {
x1: p00.x.toFixed(1),
y1: p00.y.toFixed(1),
x2: (p00.x + 26).toFixed(1),
y2: p00.y.toFixed(1),
stroke: "#ef4444",
"stroke-width": "2"
}));
gStock.appendChild(createSvgEl("line", {
x1: p00.x.toFixed(1),
y1: p00.y.toFixed(1),
x2: p00.x.toFixed(1),
y2: (p00.y - 26).toFixed(1),
stroke: "#10b981",
"stroke-width": "2"
}));
gStock.appendChild(createSvgEl("circle", {
cx: p00.x.toFixed(1),
cy: p00.y.toFixed(1),
r: "3.5",
fill: "#f59e0b"
}));
var lblZero = createSvgEl("text", {
x: (p00.x - 4).toFixed(1),
y: (p00.y + 14).toFixed(1),
fill: "#f59e0b",
"font-size": "11",
"font-family": "Consolas, monospace",
"text-anchor": "end"
});
lblZero.textContent = "(0,0)";
gStock.appendChild(lblZero);
var lblSize = createSvgEl("text", {
x: pWH.x.toFixed(1),
y: (pWH.y - 6).toFixed(1),
fill: "#94a3b8",
"font-size": "11",
"font-family": "Consolas, monospace",
"text-anchor": "end"
});
lblSize.textContent = w + " × " + h + " мм";
gStock.appendChild(lblSize);
}
function isContourSelected(st, partId, contourId) {
var refs = st.selectedContourRefs || new Array();
for (var i = 0; refs.length > i; i++) {
var ref = refs.at(i);
if (ref.partId === partId && ref.contourId === contourId) return true;
}
return false;
}
function renderParts(gParts, st, view) {
gParts.innerHTML = "";
var G = window.LaserGeom2D;
if (!G) return;
var safeMinX = st.marginX;
var safeMinY = st.marginY;
var safeMaxX = st.stockWidth - st.marginX;
var safeMaxY = st.stockHeight - st.marginY;
var hlLayerId = st.highlightLayerId || null;
var renderEntries = new Array();
for (var pIdx = 0; st.parts.length > pIdx; pIdx++) {
var rawPart = st.parts.at(pIdx);
var rawBounds = G.getPartWorldBounds(rawPart);
var rawArea = Math.max(0, rawBounds.width) * Math.max(0, rawBounds.height);
renderEntries.push({
part: rawPart,
bounds: rawBounds,
area: rawArea
});
}
renderEntries.sort(function (a, b) {
return b.area - a.area;
});
for (var i = 0; renderEntries.length > i; i++) {
var item = renderEntries.at(i);
var part = item.part;
var pBounds = item.bounds;
var partSelected = st.selectedPartIds.indexOf(part.id) >= 0;
var worldContours = G.getPartWorldContours(part);
var contourEntries = new Array();
for (var cIdx = 0; worldContours.length > cIdx; cIdx++) {
var wc = worldContours.at(cIdx);
var cb = G.getPointsBounds(wc.points);
contourEntries.push({
contour: wc,
area: Math.max(0, cb.width) * Math.max(0, cb.height)
});
}
contourEntries.sort(function (a, b) {
return b.area - a.area;
});
var outOfSafe = part.enabled && (
safeMinX - 0.05 > pBounds.minX ||
pBounds.maxX > safeMaxX + 0.05 ||
safeMinY - 0.05 > pBounds.minY ||
pBounds.maxY > safeMaxY + 0.05
);
var gPart = createSvgEl("g", {
"data-part-id": part.id,
opacity: part.enabled ? "1" : "0.35"
});
for (var j = 0; contourEntries.length > j; j++) {
var c = contourEntries.at(j).contour;
var layer = window.LaserApp ? window.LaserApp.getLayerById(c.layerId) : null;
var strokeColor = layer ? layer.color : "#38bdf8";
var layerEnabled = layer ? layer.enabled : true;
var cntSelected = partSelected || isContourSelected(st, part.id, c.id);
var isLayerHighlighted = Boolean(hlLayerId && c.layerId === hlLayerId);
var dStr = pointsToPathD(c.points, c.closed, view);
if (!dStr) continue;
if (isLayerHighlighted) {
gPart.appendChild(createSvgEl("path", {
d: dStr,
fill: "none",
stroke: "#ffffff",
"stroke-width": "2.6",
"stroke-linecap": "round",
"stroke-linejoin": "round",
opacity: "0.7"
}));
} else if (cntSelected) {
gPart.appendChild(createSvgEl("path", {
d: dStr,
fill: "none",
stroke: "#ffffff",
"stroke-width": "4.2",
"stroke-linecap": "round",
"stroke-linejoin": "round",
opacity: "0.35"
}));
}
var pathAttrs = {
d: dStr,
fill: c.closed ? "rgba(15, 23, 42, 0.01)" : "none",
stroke: isLayerHighlighted ? "#ffffff" : strokeColor,
"stroke-width": isLayerHighlighted ? "1.8" : (cntSelected ? "2.1" : "1.5"),
"stroke-linecap": "round",
"stroke-linejoin": "round",
"data-part-id": part.id,
"data-contour-id": c.id
};
if (!layerEnabled && !isLayerHighlighted) {
pathAttrs["stroke-dasharray"] = "4 3";
pathAttrs.opacity = "0.4";
}
gPart.appendChild(createSvgEl("path", pathAttrs));
}
if (partSelected || outOfSafe) {
var b0 = worldToScreen(pBounds.minX, pBounds.minY, view);
var b1 = worldToScreen(pBounds.maxX, pBounds.maxY, view);
gPart.appendChild(createSvgEl("rect", {
x: (b0.x - 3).toFixed(1),
y: (b1.y - 3).toFixed(1),
width: Math.max(4, b1.x - b0.x + 6).toFixed(1),
height: Math.max(4, b0.y - b1.y + 6).toFixed(1),
fill: "none",
stroke: outOfSafe ? "#ef4444" : "#38bdf8",
"stroke-width": "1.1",
"stroke-dasharray": outOfSafe ? "4 2" : "3 3"
}));
}
gParts.appendChild(gPart);
}
}
function renderCutPreview(gPreview, st, view) {
gPreview.innerHTML = "";
if (!window.LaserGcodeGen) return;
var plan = window.LaserGcodeGen.buildPlan();
updateLayoutSummary(st, plan);
if (!st.showCutPreview) return;
var curPos = { x: 0, y: 0 };
var stepNum = 1;
for (var i = 0; plan.layersPlan.length > i; i++) {
var entry = plan.layersPlan.at(i);
for (var j = 0; entry.contours.length > j; j++) {
var pts = entry.contours.at(j).points;
if (!pts || 2 > pts.length) continue;
var firstPt = pts.at(0);
var lastPt = pts.at(pts.length - 1);
var sFrom = worldToScreen(curPos.x, curPos.y, view);
var sTo = worldToScreen(firstPt.x, firstPt.y, view);
gPreview.appendChild(createSvgEl("line", {
x1: sFrom.x.toFixed(1),
y1: sFrom.y.toFixed(1),
x2: sTo.x.toFixed(1),
y2: sTo.y.toFixed(1),
stroke: "#94a3b8",
"stroke-width": "1",
"stroke-dasharray": "3 3",
"marker-end": "url(#rapid-arrow)"
}));
gPreview.appendChild(createSvgEl("circle", {
cx: sTo.x.toFixed(1),
cy: sTo.y.toFixed(1),
r: "7",
fill: "#0f172a",
stroke: entry.layer.color,
"stroke-width": "1.2"
}));
var txt = createSvgEl("text", {
x: sTo.x.toFixed(1),
y: (sTo.y + 3).toFixed(1),
fill: "#f1f5f9",
"font-size": "9",
"font-family": "Consolas, monospace",
"text-anchor": "middle"
});
txt.textContent = String(stepNum++);
gPreview.appendChild(txt);
curPos = lastPt;
}
}
}
function updateLayoutSummary(st, plan) {
var infoEl = document.getElementById("layout-bounds-info");
if (!infoEl || !window.LaserGeom2D) return;
var b = window.LaserGeom2D.getLayoutBounds(st.parts, st.layers);
var w = Math.round(b.width * 10) / 10;
var h = Math.round(b.height * 10) / 10;
infoEl.textContent = "Раскладка: " + w + " × " + h +
" мм | Рез: " + plan.totalCutMm + " мм (~" + plan.estMinutes + " мин)";
}
function renderOverlay(gOverlay, marqueeRect) {
gOverlay.innerHTML = "";
if (!marqueeRect) return;
gOverlay.appendChild(createSvgEl("rect", {
x: marqueeRect.x.toFixed(1),
y: marqueeRect.y.toFixed(1),
width: marqueeRect.width.toFixed(1),
height: marqueeRect.height.toFixed(1),
fill: "rgba(56, 189, 248, 0.14)",
stroke: "#38bdf8",
"stroke-width": "1",
"stroke-dasharray": "4 2"
}));
}
function drawScene(view, marqueeRect) {
var refs = ensureSvgStructure();
var st = window.LaserState;
if (!refs || !st) return;
renderStockAndGrid(refs.stock, st, view);
renderParts(refs.parts, st, view);
renderCutPreview(refs.preview, st, view);
renderOverlay(refs.overlay, marqueeRect);
}
window.LaserRender = {
drawScene: drawScene,
worldToScreen: worldToScreen
};
})();
