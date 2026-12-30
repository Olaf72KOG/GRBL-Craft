(function () {
"use strict";
var RAMP_LEN_MM = 2.0;
function fmt(n) {
return (Math.round(Number(n) * 1000) / 1000).toString();
}
function getMaxSpindleS() {
var settings = window.LaserState && window.LaserState.machine
? window.LaserState.machine.grblSettings
: null;
var raw = settings && settings["$30"] ? Number(settings["$30"]) : 1000;
return raw > 0 ? raw : 1000;
}
function rotateClosedPointsToNearest(points, refPt) {
var G = window.LaserGeom2D;
if (!points || 2 > points.length) return points.slice();
var bestIdx = 0;
var bestDist = Infinity;
for (var i = 0; points.length > i; i++) {
var d = G.dist(refPt, points.at(i));
if (bestDist > d) {
bestDist = d;
bestIdx = i;
}
}
return points.slice(bestIdx).concat(points.slice(0, bestIdx));
}
function collectLayerContours(layerId) {
var st = window.LaserState;
var G = window.LaserGeom2D;
var items = new Array();
if (!st || !G) return items;
for (var i = 0; st.parts.length > i; i++) {
var part = st.parts.at(i);
if (!part.enabled) continue;
var worldContours = G.getPartWorldContours(part);
for (var j = 0; worldContours.length > j; j++) {
var c = worldContours.at(j);
if (c.layerId === layerId && c.points && c.points.length >= 2) {
items.push(c);
}
}
}
return items;
}
function orderContoursNearest(contours, startPos) {
var G = window.LaserGeom2D;
var pool = contours.slice();
var ordered = new Array();
var cur = { x: startPos.x, y: startPos.y };
while (pool.length > 0) {
var bestIdx = 0;
var bestDist = Infinity;
var bestReverse = false;
for (var i = 0; pool.length > i; i++) {
var c = pool.at(i);
var pts = c.points;
if (c.closed) {
for (var k = 0; pts.length > k; k++) {
var d = G.dist(cur, pts.at(k));
if (bestDist > d) {
bestDist = d;
bestIdx = i;
bestReverse = false;
}
}
} else {
var dStart = G.dist(cur, pts.at(0));
var dEnd = G.dist(cur, pts.at(pts.length - 1));
if (bestDist > dStart) {
bestDist = dStart;
bestIdx = i;
bestReverse = false;
}
if (bestDist > dEnd) {
bestDist = dEnd;
bestIdx = i;
bestReverse = true;
}
}
}
var chosen = pool.splice(bestIdx, 1).at(0);
var finalPts;
if (chosen.closed) {
finalPts = rotateClosedPointsToNearest(chosen.points, cur);
finalPts.push({ x: finalPts.at(0).x, y: finalPts.at(0).y });
} else {
finalPts = bestReverse ? chosen.points.slice().reverse() : chosen.points.slice();
}
ordered.push({
id: chosen.id,
partId: chosen.partId,
layerId: chosen.layerId,
closed: chosen.closed,
points: finalPts
});
cur = finalPts.at(finalPts.length - 1);
}
return { ordered: ordered, endPos: cur };
}
function buildPlan() {
var st = window.LaserState;
var G = window.LaserGeom2D;
if (!st || !G) {
return { layersPlan: new Array(), totalCutMm: 0, totalRapidMm: 0, estMinutes: 0 };
}
var curPos = { x: 0, y: 0 };
var layersPlan = new Array();
var totalCutMm = 0;
var totalRapidMm = 0;
var totalSeconds = 0;
for (var i = 0; st.layers.length > i; i++) {
var layer = st.layers.at(i);
if (!layer.enabled) continue;
var rawContours = collectLayerContours(layer.id);
if (rawContours.length === 0) continue;
var simPt = { x: curPos.x, y: curPos.y };
var sorted = orderContoursNearest(rawContours, curPos);
curPos = sorted.endPos;
var passes = Math.max(1, Math.min(50, parseInt(layer.passes, 10) || 1));
var speed = Math.max(10, Number(layer.speed) || 600);
var passDelay = Math.max(0, Number(layer.passDelay) || 0);
var layerCutTotal = 0;
for (var cIdx = 0; sorted.ordered.length > cIdx; cIdx++) {
var cnt = sorted.ordered.at(cIdx);
var pts = cnt.points;
var onePassLen = G.polylineLength(pts, false);
totalRapidMm += G.dist(simPt, pts.at(0));
if (!cnt.closed && passes > 1) {
totalRapidMm += onePassLen * (passes - 1);
}
layerCutTotal += onePassLen * passes;
totalSeconds += (passes - 1) * passDelay;
simPt = pts.at(pts.length - 1);
}
totalCutMm += layerCutTotal;
totalSeconds += (layerCutTotal / speed) * 60;
layersPlan.push({
layer: layer,
contours: sorted.ordered
});
}
if (layersPlan.length > 0) {
totalRapidMm += G.dist(curPos, { x: 0, y: 0 });
}
totalSeconds += (totalRapidMm / 4000) * 60;
return {
layersPlan: layersPlan,
totalCutMm: Math.round(totalCutMm * 10) / 10,
totalRapidMm: Math.round(totalRapidMm * 10) / 10,
estMinutes: Math.max(0, Math.round((totalSeconds / 60) * 10) / 10)
};
}
function getCornerPowerRatio(layer) {
var raw = typeof layer.cornerPowerPct === "number" && !isNaN(layer.cornerPowerPct)
? layer.cornerPowerPct
: 10;
if (0 > raw) raw = 0;
if (raw > 100) raw = 100;
return raw / 100;
}
function buildRampedPassMoves(pts, sLow, sHigh) {
var G = window.LaserGeom2D;
var moves = new Array();
if (!pts || 2 > pts.length) return moves;
var totalLen = G ? G.polylineLength(pts, false) : 0;
if (sLow >= sHigh || RAMP_LEN_MM * 2 >= totalLen) {
for (var i = 1; pts.length > i; i++) {
moves.push({ x: pts.at(i).x, y: pts.at(i).y, s: sLow });
}
return moves;
}
var cutStart = RAMP_LEN_MM;
var cutEnd = totalLen - RAMP_LEN_MM;
var walked = 0;
for (var j = 1; pts.length > j; j++) {
var p1 = pts.at(j - 1);
var p2 = pts.at(j);
var segLen = G.dist(p1, p2);
if (1e-6 >= segLen) continue;
var segStart = walked;
var segEnd = walked + segLen;
var splits = new Array();
if (cutStart > segStart && segEnd > cutStart) {
splits.push((cutStart - segStart) / segLen);
}
if (cutEnd > segStart && segEnd > cutEnd) {
splits.push((cutEnd - segStart) / segLen);
}
splits.push(1);
var prevT = 0;
for (var m = 0; splits.length > m; m++) {
var curT = splits.at(m);
if (1e-5 >= curT - prevT) continue;
var midDist = segStart + ((prevT + curT) * 0.5) * segLen;
var segS = (midDist >= cutStart && cutEnd >= midDist) ? sHigh : sLow;
moves.push({
x: p1.x + (p2.x - p1.x) * curT,
y: p1.y + (p2.y - p1.y) * curT,
s: segS
});
prevT = curT;
}
walked = segEnd;
}
return moves;
}
function appendContourLines(lines, contour, layer, laserCmd, sVal, speed, passes, passDelay) {
var pts = contour.points;
if (!pts || 2 > pts.length) return;
var cornerRatio = getCornerPowerRatio(layer);
var useRamp = layer.mode === "engrave" && laserCmd === "M3" && sVal > 0 && 1 > cornerRatio;
var sLow = useRamp ? Math.round(sVal * cornerRatio) : sVal;
var passMoves = useRamp ? buildRampedPassMoves(pts, sLow, sVal) : null;
var startS = (useRamp && passMoves.length > 0) ? passMoves.at(0).s : sVal;
lines.push("M5");
lines.push("G0 X" + fmt(pts.at(0).x) + " Y" + fmt(pts.at(0).y));
lines.push(laserCmd + " S" + startS);
for (var p = 1; passes >= p; p++) {
var activeS = startS;
if (p > 1 && !contour.closed) {
lines.push("M5");
lines.push("G0 X" + fmt(pts.at(0).x) + " Y" + fmt(pts.at(0).y));
lines.push(laserCmd + " S" + startS);
activeS = startS;
}
if (useRamp) {
for (var m = 0; passMoves.length > m; m++) {
var mv = passMoves.at(m);
var fPart = (p === 1 && m === 0) ? (" F" + speed) : "";
var sPart = "";
if (mv.s !== activeS) {
sPart = " S" + mv.s;
activeS = mv.s;
}
lines.push("G1 X" + fmt(mv.x) + " Y" + fmt(mv.y) + fPart + sPart);
}
} else {
for (var k = 1; pts.length > k; k++) {
var feedPart = (p === 1 && k === 1) ? (" F" + speed) : "";
lines.push("G1 X" + fmt(pts.at(k).x) + " Y" + fmt(pts.at(k).y) + feedPart);
}
}
if (passes > p && passDelay > 0) {
lines.push("M5");
lines.push("G4 P" + fmt(passDelay) + " ; Пауза охлаждения");
if (contour.closed) {
lines.push(laserCmd + " S" + startS);
activeS = startS;
}
}
}
lines.push("M5");
}
function generateContourGcode(contour, layer) {
var st = window.LaserState;
if (!st || !contour || !layer) return new Array();
var maxS = getMaxSpindleS();
var laserCmd = st.laserMode === "M4" ? "M4" : "M3";
var passes = Math.max(1, Math.min(50, parseInt(layer.passes, 10) || 1));
var speed = Math.max(10, Math.round(Number(layer.speed) || 600));
var powerPct = Math.max(0, Math.min(100, Number(layer.power) || 0));
var sVal = Math.round((powerPct / 100) * maxS);
var passDelay = Math.max(0, Number(layer.passDelay) || 0);
var lines = new Array();
appendContourLines(lines, contour, layer, laserCmd, sVal, speed, passes, passDelay);
return lines;
}
function generateGcode() {
var st = window.LaserState;
if (!st) return "";
var maxS = getMaxSpindleS();
var laserCmd = st.laserMode === "M4" ? "M4" : "M3";
var plan = buildPlan();
var lines = new Array();
lines.push("; ==========================================");
lines.push("; LaserFlow G-code (MKS-DLC32 / " + laserCmd + ")");
lines.push("; Заготовка: " + st.stockWidth + " x " + st.stockHeight + " мм");
lines.push("; Длина реза: " + plan.totalCutMm + " мм | Время: ~" + plan.estMinutes + " мин");
lines.push("; ==========================================");
lines.push("G21 ; Единицы измерения: миллиметры");
lines.push("G90 ; Абсолютные координаты");
lines.push("M5  ; Гарантированное выключение лазера");
if (plan.layersPlan.length === 0) {
lines.push("; Нет активных контуров для резки");
var emptyCode = lines.join("\n");
st.lastGeneratedGcode = emptyCode;
return emptyCode;
}
var airIsOn = false;
for (var i = 0; plan.layersPlan.length > i; i++) {
var entry = plan.layersPlan.at(i);
var layer = entry.layer;
var passes = Math.max(1, Math.min(50, parseInt(layer.passes, 10) || 1));
var speed = Math.max(10, Math.round(Number(layer.speed) || 600));
var powerPct = Math.max(0, Math.min(100, Number(layer.power) || 0));
var sVal = Math.round((powerPct / 100) * maxS);
var passDelay = Math.max(0, Number(layer.passDelay) || 0);
var cornerNote = (layer.mode === "engrave" && laserCmd === "M3")
? (", компенсация: " + Math.round(getCornerPowerRatio(layer) * 100) + "%")
: "";
lines.push("");
lines.push("; --- Слой: " + layer.name + " (" + layer.mode + ", " + laserCmd + ", F" + speed + ", " + powerPct + "% = S" + sVal + cornerNote + ", проходов: " + passes + ") ---");
if (layer.airAssist && !airIsOn) {
lines.push("M8 ; Включить обдув");
airIsOn = true;
} else if (!layer.airAssist && airIsOn) {
lines.push("M9 ; Выключить обдув");
airIsOn = false;
}
for (var cIdx = 0; entry.contours.length > cIdx; cIdx++) {
var contour = entry.contours.at(cIdx);
if (!contour.points || 2 > contour.points.length) continue;
if (passes > 1) {
lines.push("; Контур " + (cIdx + 1) + " из " + entry.contours.length + " (" + passes + " прох. подряд)");
}
appendContourLines(lines, contour, layer, laserCmd, sVal, speed, passes, passDelay);
}
}
lines.push("");
if (airIsOn) {
lines.push("M9 ; Выключить обдув");
}
lines.push("M5");
lines.push("G0 X0 Y0 ; Возврат в рабочий ноль");
var result = lines.join("\n");
st.lastGeneratedGcode = result;
return result;
}
function generateFrameGcode(aimS) {
var st = window.LaserState;
var G = window.LaserGeom2D;
if (!st || !G) return new Array();
var bounds = G.getLayoutBounds(st.parts, st.layers);
if (0 >= bounds.width && 0 >= bounds.height) return new Array();
var safeS = Math.max(1, Math.min(50, Math.round(Number(aimS) || 3)));
var x1 = fmt(bounds.minX);
var y1 = fmt(bounds.minY);
var x2 = fmt(bounds.maxX);
var y2 = fmt(bounds.maxY);
return [
"G21",
"G90",
"M5",
"G0 X" + x1 + " Y" + y1,
"M3 S" + safeS,
"G1 X" + x2 + " Y" + y1 + " F2500",
"G1 X" + x2 + " Y" + y2,
"G1 X" + x1 + " Y" + y2,
"G1 X" + x1 + " Y" + y1,
"M5",
"G0 X0 Y0"
];
}
window.LaserGcodeGen = {
buildPlan: buildPlan,
generateGcode: generateGcode,
generateContourGcode: generateContourGcode,
generateFrameGcode: generateFrameGcode
};
})();
