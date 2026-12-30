(function () {
"use strict";
var WELD_TOL = 0.15;
var DUP_TOL = 0.05;
var MIN_AREA_MM2 = 0.05;
function arcPointsFromBulge(p1, p2, bulge) {
if (!bulge || 1e-6 > Math.abs(bulge)) return [p2];
var dx = p2.x - p1.x;
var dy = p2.y - p1.y;
var chord = Math.sqrt(dx * dx + dy * dy);
if (1e-6 > chord) return [p2];
var theta = 4 * Math.atan(bulge);
var sinHalf = Math.sin(Math.abs(theta) * 0.5);
if (1e-6 > sinHalf) return [p2];
var radius = chord / (2 * sinHalf);
var sagitta = Math.abs(bulge) * chord * 0.5;
var distToCenter = radius - sagitta;
var sign = bulge > 0 ? 1 : -1;
var mx = (p1.x + p2.x) * 0.5;
var my = (p1.y + p2.y) * 0.5;
var nx = (-dy / chord) * sign;
var ny = (dx / chord) * sign;
var cx = mx + nx * distToCenter;
var cy = my + ny * distToCenter;
var a1 = Math.atan2(p1.y - cy, p1.x - cx);
var steps = Math.max(4, Math.min(64, Math.ceil((Math.abs(theta) * radius) / 0.8)));
var pts = [];
for (var i = 1; steps >= i; i++) {
var a = a1 + (theta * i) / steps;
pts.push({
x: cx + radius * Math.cos(a),
y: cy + radius * Math.sin(a)
});
}
pts[pts.length - 1] = { x: p2.x, y: p2.y };
return pts;
}
function buildPolyFromBulgeVertices(verts, closed) {
if (!verts || 2 > verts.length) return [];
var out = [{ x: verts[0].x, y: verts[0].y }];
var count = closed ? verts.length : verts.length - 1;
for (var i = 0; count > i; i++) {
var v1 = verts[i];
var v2 = verts[(i + 1) % verts.length];
var seg = arcPointsFromBulge(v1, v2, v1.bulge || 0);
for (var k = 0; seg.length > k; k++) {
out.push(seg[k]);
}
}
return out;
}
function sampleCircleOrArc(cx, cy, r, startDeg, endDeg, isCircle) {
if (0 >= r) return [];
var a1 = isCircle ? 0 : (startDeg * Math.PI) / 180;
var a2 = isCircle ? Math.PI * 2 : (endDeg * Math.PI) / 180;
if (!isCircle && a1 >= a2) a2 += Math.PI * 2;
var sweep = a2 - a1;
var steps = Math.max(12, Math.min(128, Math.ceil((sweep * r) / 0.8)));
var pts = [];
for (var i = 0; steps >= i; i++) {
var a = a1 + (sweep * i) / steps;
pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
}
return pts;
}
function parsePairs(text) {
var lines = String(text || "").split(/\r?\n/);
var pairs = [];
for (var i = 0; lines.length - 1 > i; i += 2) {
var code = parseInt(lines[i].trim(), 10);
var val = lines[i + 1].trim();
if (!isNaN(code)) pairs.push({ code: code, val: val });
}
return pairs;
}
function parseEntities(pairs) {
var openChains = [];
var closedPolys = [];
var inEntities = false;
var i = 0;
while (pairs.length > i) {
var p = pairs[i];
if (p.code === 0 && p.val === "SECTION") {
if (pairs[i + 1] && pairs[i + 1].code === 2 && pairs[i + 1].val === "ENTITIES") {
inEntities = true;
}
i += 2;
continue;
}
if (p.code === 0 && p.val === "ENDSEC") {
if (inEntities) break;
i++;
continue;
}
if (!inEntities || p.code !== 0) {
i++;
continue;
}
var type = p.val;
i++;
if (type === "LINE") {
var x1 = 0, y1 = 0, x2 = 0, y2 = 0;
while (pairs.length > i && pairs[i].code !== 0) {
var c = pairs[i].code;
var v = Number(pairs[i].val);
if (c === 10) x1 = v;
else if (c === 20) y1 = v;
else if (c === 11) x2 = v;
else if (c === 21) y2 = v;
i++;
}
openChains.push([{ x: x1, y: y1 }, { x: x2, y: y2 }]);
} else if (type === "LWPOLYLINE") {
var verts = [];
var curV = null;
var flags = 0;
while (pairs.length > i && pairs[i].code !== 0) {
var lc = pairs[i].code;
var lv = Number(pairs[i].val);
if (lc === 70) flags = parseInt(pairs[i].val, 10) || 0;
else if (lc === 10) {
if (curV) verts.push(curV);
curV = { x: lv, y: 0, bulge: 0 };
} else if (lc === 20 && curV) curV.y = lv;
else if (lc === 42 && curV) curV.bulge = lv;
i++;
}
if (curV) verts.push(curV);
var isClosed = (flags & 1) === 1;
var polyPts = buildPolyFromBulgeVertices(verts, isClosed);
if (polyPts.length >= 2) {
if (isClosed) closedPolys.push(polyPts);
else openChains.push(polyPts);
}
} else if (type === "POLYLINE") {
var pFlags = 0;
while (pairs.length > i && pairs[i].code !== 0) {
if (pairs[i].code === 70) pFlags = parseInt(pairs[i].val, 10) || 0;
i++;
}
var pVerts = [];
while (pairs.length > i) {
if (pairs[i].code === 0 && pairs[i].val === "SEQEND") {
i++;
break;
}
if (pairs[i].code === 0 && pairs[i].val === "VERTEX") {
i++;
var vx = 0, vy = 0, vb = 0;
while (pairs.length > i && pairs[i].code !== 0) {
var vc = pairs[i].code;
var vv = Number(pairs[i].val);
if (vc === 10) vx = vv;
else if (vc === 20) vy = vv;
else if (vc === 42) vb = vv;
i++;
}
pVerts.push({ x: vx, y: vy, bulge: vb });
} else {
i++;
}
}
var pClosed = (pFlags & 1) === 1;
var pts3d = buildPolyFromBulgeVertices(pVerts, pClosed);
if (pts3d.length >= 2) {
if (pClosed) closedPolys.push(pts3d);
else openChains.push(pts3d);
}
} else if (type === "CIRCLE" || type === "ARC") {
var cx = 0, cy = 0, r = 0, sa = 0, ea = 360;
while (pairs.length > i && pairs[i].code !== 0) {
var ac = pairs[i].code;
var av = Number(pairs[i].val);
if (ac === 10) cx = av;
else if (ac === 20) cy = av;
else if (ac === 40) r = av;
else if (ac === 50) sa = av;
else if (ac === 51) ea = av;
i++;
}
var arcPts = sampleCircleOrArc(cx, cy, r, sa, ea, type === "CIRCLE");
if (arcPts.length >= 3) {
if (type === "CIRCLE") closedPolys.push(arcPts);
else openChains.push(arcPts);
}
}
}
return { openChains: openChains, closedPolys: closedPolys };
}
function weldChains(chains) {
var G = window.LaserGeom2D;
var pool = chains.map(function (c) { return c.slice(); });
var merged = true;
while (merged) {
merged = false;
for (var i = 0; pool.length > i; i++) {
var a = pool[i];
if (!a || 2 > a.length) continue;
var aStart = a[0];
var aEnd = a[a.length - 1];
if (WELD_TOL >= G.dist(aStart, aEnd) && a.length > 3) continue;
for (var j = i + 1; pool.length > j; j++) {
var b = pool[j];
if (!b || 2 > b.length) continue;
var bStart = b[0];
var bEnd = b[b.length - 1];
if (WELD_TOL >= G.dist(aEnd, bStart)) {
pool[i] = a.concat(b.slice(1));
} else if (WELD_TOL >= G.dist(aEnd, bEnd)) {
pool[i] = a.concat(b.slice(0, -1).reverse());
} else if (WELD_TOL >= G.dist(aStart, bEnd)) {
pool[i] = b.concat(a.slice(1));
} else if (WELD_TOL >= G.dist(aStart, bStart)) {
pool[i] = b.slice(1).reverse().concat(a);
} else {
continue;
}
pool.splice(j, 1);
merged = true;
break;
}
if (merged) break;
}
}
return pool;
}
function cleanConsecutivePoints(pts, closed) {
var G = window.LaserGeom2D;
if (!pts || 2 > pts.length) return [];
var out = [pts[0]];
for (var i = 1; pts.length > i; i++) {
if (G.dist(out[out.length - 1], pts[i]) > 1e-4) {
out.push(pts[i]);
}
}
if (closed && out.length > 2 && 1e-4 >= G.dist(out[0], out[out.length - 1])) {
out.pop();
}
return out;
}
function areContoursDuplicate(a, b) {
var G = window.LaserGeom2D;
if (Boolean(a.closed) !== Boolean(b.closed)) return false;
var pa = a.points;
var pb = b.points;
if (pa.length !== pb.length || 2 > pa.length) return false;
var ba = G.getPointsBounds(pa);
var bb = G.getPointsBounds(pb);
if (Math.abs(ba.minX - bb.minX) > DUP_TOL || Math.abs(ba.maxX - bb.maxX) > DUP_TOL ||
Math.abs(ba.minY - bb.minY) > DUP_TOL || Math.abs(ba.maxY - bb.maxY) > DUP_TOL) {
return false;
}
var n = pa.length;
if (!a.closed) {
var fwdOk = true;
var revOk = true;
for (var i = 0; n > i; i++) {
if (G.dist(pa[i], pb[i]) > DUP_TOL) fwdOk = false;
if (G.dist(pa[i], pb[n - 1 - i]) > DUP_TOL) revOk = false;
}
return fwdOk || revOk;
}
for (var shift = 0; n > shift; shift++) {
if (DUP_TOL >= G.dist(pa[0], pb[shift])) {
var matchFwd = true;
var matchRev = true;
for (var k = 1; n > k; k++) {
var idxFwd = (shift + k) % n;
var idxRev = (shift - k + n) % n;
if (G.dist(pa[k], pb[idxFwd]) > DUP_TOL) matchFwd = false;
if (G.dist(pa[k], pb[idxRev]) > DUP_TOL) matchRev = false;
if (!matchFwd && !matchRev) break;
}
if (matchFwd || matchRev) return true;
}
}
return false;
}
function deduplicateContours(list) {
var unique = [];
for (var i = 0; list.length > i; i++) {
var isDup = false;
for (var j = 0; unique.length > j; j++) {
if (areContoursDuplicate(list[i], unique[j])) {
isDup = true;
break;
}
}
if (!isDup) unique.push(list[i]);
}
return unique;
}
function resolveDefaultLayerIds() {
var st = window.LaserState;
var layers = st && Array.isArray(st.layers) ? st.layers : [];
if (layers.length === 0) {
return { innerId: "layer_1", outerId: "layer_2" };
}
var hasL1 = layers.some(function (l) { return l.id === "layer_1"; });
var hasL2 = layers.some(function (l) { return l.id === "layer_2"; });
var innerId = hasL1 ? "layer_1" : layers[0].id;
var outerId = hasL2 ? "layer_2" : (layers.length > 1 ? layers[1].id : layers[0].id);
return { innerId: innerId, outerId: outerId };
}
function parseDxfText(dxfText, fileName) {
var G = window.LaserGeom2D;
if (!G) throw new Error("Модуль LaserGeom2D не загружен");
var pairs = parsePairs(dxfText);
var raw = parseEntities(pairs);
var welded = weldChains(raw.openChains);
var candidates = [];
for (var i = 0; raw.closedPolys.length > i; i++) {
var cp = cleanConsecutivePoints(raw.closedPolys[i], true);
if (cp.length >= 3) candidates.push({ points: cp, closed: true });
}
for (var j = 0; welded.length > j; j++) {
var ch = welded[j];
if (2 > ch.length) continue;
var closed = ch.length > 3 && WELD_TOL >= G.dist(ch[0], ch[ch.length - 1]);
var cleanCh = cleanConsecutivePoints(ch, closed);
if ((closed && cleanCh.length >= 3) || (!closed && cleanCh.length >= 2)) {
candidates.push({ points: cleanCh, closed: closed });
}
}
var uniqueCandidates = deduplicateContours(candidates);
var filtered = [];
var allPts = [];
for (var k = 0; uniqueCandidates.length > k; k++) {
var item = uniqueCandidates[k];
if (item.closed) {
if (MIN_AREA_MM2 > G.polygonArea(item.points)) continue;
} else {
if (0.5 > G.polylineLength(item.points, false)) continue;
}
filtered.push(item);
for (var m = 0; item.points.length > m; m++) {
allPts.push(item.points[m]);
}
}
if (filtered.length === 0) {
throw new Error("В файле «" + (fileName || "DXF") + "» не найдено подходящих контуров.");
}
var bounds = G.getPointsBounds(allPts);
for (var n = 0; filtered.length > n; n++) {
var pts = filtered[n].points;
for (var p = 0; pts.length > p; p++) {
pts[p] = {
x: Math.round((pts[p].x - bounds.minX) * 1000) / 1000,
y: Math.round((pts[p].y - bounds.minY) * 1000) / 1000
};
}
}
var layerIds = resolveDefaultLayerIds();
var contours = [];
for (var idx = 0; filtered.length > idx; idx++) {
var cur = filtered[idx];
var depth = 0;
if (cur.closed) {
for (var otherIdx = 0; filtered.length > otherIdx; otherIdx++) {
if (idx === otherIdx || !filtered[otherIdx].closed) continue;
if (G.isContourInsideContour(cur.points, filtered[otherIdx].points)) {
depth++;
}
}
}
var isInnerHole = cur.closed && (depth % 2 === 1);
contours.push({
id: "c_" + (idx + 1),
layerId: isInnerHole ? layerIds.innerId : layerIds.outerId,
closed: cur.closed,
points: cur.points
});
}
return {
fileName: fileName || "detail.dxf",
width: Math.round(bounds.width * 100) / 100,
height: Math.round(bounds.height * 100) / 100,
contours: contours
};
}
window.LaserDxfImporter = {
parseDxfText: parseDxfText
};
})();
