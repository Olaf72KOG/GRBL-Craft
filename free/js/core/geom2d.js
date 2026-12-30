(function () {
"use strict";
function dist(p1, p2) {
var dx = p2.x - p1.x;
var dy = p2.y - p1.y;
return Math.sqrt(dx * dx + dy * dy);
}
function polylineLength(points, closed) {
if (!Array.isArray(points) || 2 > points.length) return 0;
var total = 0;
for (var i = 1; points.length > i; i++) {
total += dist(points[i - 1], points[i]);
}
if (closed && points.length > 2) {
total += dist(points[points.length - 1], points[0]);
}
return total;
}
function signedArea(points) {
if (!Array.isArray(points) || 3 > points.length) return 0;
var area = 0;
var n = points.length;
for (var i = 0; n > i; i++) {
var p1 = points[i];
var p2 = points[(i + 1) % n];
area += (p1.x * p2.y - p2.x * p1.y);
}
return area * 0.5;
}
function polygonArea(points) {
return Math.abs(signedArea(points));
}
function getPointsBounds(points) {
if (!Array.isArray(points) || points.length === 0) {
return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
}
var minX = Infinity;
var minY = Infinity;
var maxX = -Infinity;
var maxY = -Infinity;
for (var i = 0; points.length > i; i++) {
var p = points[i];
if (minX > p.x) minX = p.x;
if (minY > p.y) minY = p.y;
if (p.x > maxX) maxX = p.x;
if (p.y > maxY) maxY = p.y;
}
return {
minX: minX,
minY: minY,
maxX: maxX,
maxY: maxY,
width: maxX - minX,
height: maxY - minY
};
}
function pointInPolygon(pt, polygon) {
if (!Array.isArray(polygon) || 3 > polygon.length) return false;
var inside = false;
var n = polygon.length;
for (var i = 0, j = n - 1; n > i; j = i++) {
var xi = polygon[i].x;
var yi = polygon[i].y;
var xj = polygon[j].x;
var yj = polygon[j].y;
var intersect = ((yi > pt.y) !== (yj > pt.y)) &&
((xj - xi) * (pt.y - yi) / ((yj - yi) || 1e-12) + xi > pt.x);
if (intersect) inside = !inside;
}
return inside;
}
function isContourInsideContour(innerPts, outerPts) {
if (!Array.isArray(innerPts) || innerPts.length === 0) return false;
if (!Array.isArray(outerPts) || 3 > outerPts.length) return false;
var bIn = getPointsBounds(innerPts);
var bOut = getPointsBounds(outerPts);
if (bOut.minX > bIn.minX || bIn.maxX > bOut.maxX || bOut.minY > bIn.minY || bIn.maxY > bOut.maxY) {
return false;
}
var sampleStep = Math.max(1, Math.floor(innerPts.length / 6));
for (var i = 0; innerPts.length > i; i += sampleStep) {
if (!pointInPolygon(innerPts[i], outerPts)) return false;
}
return true;
}
function transformLocalPoint(pt, part) {
var w = Number(part.baseWidth) || 0;
var h = Number(part.baseHeight) || 0;
var cx = w * 0.5;
var cy = h * 0.5;
var lx = pt.x - cx;
var ly = pt.y - cy;
if (part.flipX) lx = -lx;
if (part.flipY) ly = -ly;
var deg = Number(part.rotation) || 0;
if (deg !== 0) {
var rad = (deg * Math.PI) / 180;
var cosA = Math.cos(rad);
var sinA = Math.sin(rad);
var rx = lx * cosA - ly * sinA;
var ry = lx * sinA + ly * cosA;
lx = rx;
ly = ry;
}
return {
x: (Number(part.x) || 0) + cx + lx,
y: (Number(part.y) || 0) + cy + ly
};
}
function getPartWorldContours(part) {
if (!part || !Array.isArray(part.contours)) return [];
var result = [];
for (var i = 0; part.contours.length > i; i++) {
var c = part.contours[i];
var srcPts = c.points || [];
var worldPts = [];
for (var j = 0; srcPts.length > j; j++) {
worldPts.push(transformLocalPoint(srcPts[j], part));
}
result.push({
id: c.id,
partId: part.id,
layerId: c.layerId,
closed: c.closed !== false,
points: worldPts
});
}
return result;
}
function getPartWorldBounds(part) {
var contours = getPartWorldContours(part);
var allPts = [];
for (var i = 0; contours.length > i; i++) {
var pts = contours[i].points;
for (var j = 0; pts.length > j; j++) {
allPts.push(pts[j]);
}
}
return getPointsBounds(allPts);
}
function getLayoutBounds(parts, layers) {
var allPts = [];
var list = Array.isArray(parts) ? parts : [];
for (var i = 0; list.length > i; i++) {
var p = list[i];
if (!p.enabled) continue;
var contours = getPartWorldContours(p);
for (var j = 0; contours.length > j; j++) {
var c = contours[j];
if (Array.isArray(layers)) {
var lObj = layers.find(function (l) { return l.id === c.layerId; });
if (lObj && !lObj.enabled) continue;
}
for (var k = 0; c.points.length > k; k++) {
allPts.push(c.points[k]);
}
}
}
return getPointsBounds(allPts);
}
window.LaserGeom2D = {
dist: dist,
polylineLength: polylineLength,
signedArea: signedArea,
polygonArea: polygonArea,
getPointsBounds: getPointsBounds,
pointInPolygon: pointInPolygon,
isContourInsideContour: isContourInsideContour,
transformLocalPoint: transformLocalPoint,
getPartWorldContours: getPartWorldContours,
getPartWorldBounds: getPartWorldBounds,
getLayoutBounds: getLayoutBounds
};
})();
