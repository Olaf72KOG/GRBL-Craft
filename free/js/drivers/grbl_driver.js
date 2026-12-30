(function () {
"use strict";
var port = null;
var reader = null;
var readLoopActive = false;
var pollTimer = null;
var rxBuffer = "";
var ackQueue = new Array();
var isStreaming = false;
var abortStreamFlag = false;
var listeners = {
onLine: new Array(),
onStatus: new Array(),
onConnection: new Array(),
onSetting: new Array(),
onControllerInfo: new Array()
};
function emit(eventName, payload) {
var list = listeners[eventName] || new Array();
for (var i = 0; list.length > i; i++) {
try { list.at(i)(payload); } catch (e) {}
}
}
function detectControllerName(rawText) {
var src = String(rawText || "").trim();
var upper = src.toUpperCase();
if (!src) return "GRBL";
if (upper.indexOf("DLC32") >= 0 || upper.indexOf("ESP32") >= 0 || upper.indexOf("2022010801") >= 0) {
return "MKS-DLC32";
}
if (upper.indexOf("FLUIDNC") >= 0) {
return "FluidNC";
}
if (upper.indexOf("GRBLHAL") >= 0) {
return "grblHAL";
}
var verMatch = src.match(/VER:\s*([0-9]+\.[0-9]+[a-z]?)/i);
if (verMatch && verMatch.at(1)) {
return "GRBL " + verMatch.at(1);
}
var greetMatch = src.match(/Grbl\s+([0-9]+\.[0-9]+[a-z]?)/i);
if (greetMatch && greetMatch.at(1)) {
return "GRBL " + greetMatch.at(1);
}
return "GRBL";
}
function updateControllerInfo(rawLine, isVersionTag) {
var name = detectControllerName(rawLine);
var machine = window.LaserState ? window.LaserState.machine : null;
if (machine) {
if (isVersionTag || !machine.controllerName || machine.controllerName === "GRBL") {
machine.controllerName = name;
}
if (isVersionTag) {
machine.controllerVersion = rawLine;
} else if (!machine.controllerVersion) {
machine.controllerVersion = rawLine;
}
}
emit("onControllerInfo", {
name: machine ? machine.controllerName : name,
version: machine ? machine.controllerVersion : rawLine
});
}
function flushAckQueue(reasonText) {
while (ackQueue.length > 0) {
var item = ackQueue.shift();
if (item && item.timer) clearTimeout(item.timer);
if (item && typeof item.reject === "function") {
item.reject(new Error(reasonText || "Операция прервана"));
}
}
}
function parseStatusReport(line) {
var clean = line.slice(1, -1);
var parts = clean.split("|");
var stateWord = parts.at(0) ? parts.at(0).split(":").at(0) : "Unknown";
var mPos = null;
var wPos = null;
var wco = null;
for (var i = 1; parts.length > i; i++) {
var item = parts.at(i);
if (item.indexOf("MPos:") === 0) {
mPos = item.slice(5).split(",").map(Number);
} else if (item.indexOf("WPos:") === 0) {
wPos = item.slice(5).split(",").map(Number);
} else if (item.indexOf("WCO:") === 0) {
wco = item.slice(4).split(",").map(Number);
}
}
var machine = window.LaserState ? window.LaserState.machine : null;
var x = machine ? machine.x : 0;
var y = machine ? machine.y : 0;
var mx = machine && typeof machine.mposX === "number" ? machine.mposX : 0;
var my = machine && typeof machine.mposY === "number" ? machine.mposY : 0;
if (mPos && mPos.length >= 2 && !isNaN(mPos.at(0)) && !isNaN(mPos.at(1))) {
mx = mPos.at(0);
my = mPos.at(1);
}
if (wPos && wPos.length >= 2 && !isNaN(wPos.at(0)) && !isNaN(wPos.at(1))) {
x = wPos.at(0);
y = wPos.at(1);
if (!mPos) {
mx = wco && wco.length >= 2 ? (wPos.at(0) + wco.at(0)) : wPos.at(0);
my = wco && wco.length >= 2 ? (wPos.at(1) + wco.at(1)) : wPos.at(1);
}
} else if (mPos && mPos.length >= 2 && !isNaN(mPos.at(0)) && !isNaN(mPos.at(1))) {
x = wco && wco.length >= 2 ? (mPos.at(0) - wco.at(0)) : mPos.at(0);
y = wco && wco.length >= 2 ? (mPos.at(1) - wco.at(1)) : mPos.at(1);
}
if (machine) {
machine.status = stateWord;
machine.x = Math.round(x * 1000) / 1000;
machine.y = Math.round(y * 1000) / 1000;
machine.mposX = Math.round(mx * 1000) / 1000;
machine.mposY = Math.round(my * 1000) / 1000;
}
emit("onStatus", {
status: stateWord,
x: x,
y: y,
mposX: mx,
mposY: my
});
}
function handleIncomingLine(rawLine) {
var line = rawLine.trim();
if (!line) return;
if (line.charAt(0) === String.fromCharCode(60) && line.charAt(line.length - 1) === ">") {
parseStatusReport(line);
return;
}
if (line.indexOf("[VER:") === 0) {
updateControllerInfo(line, true);
emit("onLine", line);
return;
}
if (line.indexOf("Grbl ") === 0 || line.indexOf("GrblHAL") === 0 || line.indexOf("FluidNC") === 0) {
isStreaming = false;
abortStreamFlag = true;
flushAckQueue("Контроллер перезагружен");
updateControllerInfo(line, false);
emit("onLine", line);
return;
}
if (line.charAt(0) === "$" && line.indexOf("=") > 1) {
var eq = line.indexOf("=");
var code = line.slice(0, eq).trim();
var val = line.slice(eq + 1).trim();
if (window.LaserState && window.LaserState.machine) {
window.LaserState.machine.grblSettings[code] = val;
}
emit("onSetting", { code: code, value: val });
}
if (line === "ok") {
if (ackQueue.length > 0) {
var okItem = ackQueue.shift();
if (okItem && okItem.timer) clearTimeout(okItem.timer);
if (okItem && typeof okItem.resolve === "function") okItem.resolve("ok");
}
} else if (line.indexOf("error:") === 0 || line.indexOf("ALARM:") === 0) {
if (ackQueue.length > 0) {
var errItem = ackQueue.shift();
if (errItem && errItem.timer) clearTimeout(errItem.timer);
if (errItem && typeof errItem.reject === "function") errItem.reject(new Error(line));
}
}
emit("onLine", line);
}
async function startReadLoop() {
var decoder = new TextDecoder();
readLoopActive = true;
while (port && port.readable && readLoopActive) {
try {
reader = port.readable.getReader();
while (true) {
var chunk = await reader.read();
if (chunk.done) break;
if (chunk.value) {
rxBuffer += decoder.decode(chunk.value, { stream: true });
var lines = rxBuffer.split(/\r?\n/);
rxBuffer = lines.pop();
for (var i = 0; lines.length > i; i++) {
handleIncomingLine(lines.at(i));
}
}
}
} catch (err) {
if (readLoopActive) {
emit("onLine", "[Ошибка чтения порта]: " + (err.message || err));
}
} finally {
if (reader) {
try { reader.releaseLock(); } catch (e) {}
reader = null;
}
}
}
}
async function writeRawBytes(uint8Arr) {
if (!port || !port.writable) return false;
var w = port.writable.getWriter();
try {
await w.write(uint8Arr);
return true;
} finally {
w.releaseLock();
}
}
async function sendRealtimeByte(byteVal) {
return writeRawBytes(new Uint8Array([byteVal]));
}
async function sendLine(cmdText) {
if (!port || !port.writable) throw new Error("Станок не подключён");
var encoder = new TextEncoder();
var clean = String(cmdText || "").trim();
if (!clean) return;
await writeRawBytes(encoder.encode(clean + "\n"));
}
function sendCommandAndWait(cmdText, timeoutMs) {
return new Promise(function (resolve, reject) {
var clean = String(cmdText || "").trim();
if (!clean || clean.charAt(0) === ";") {
resolve("skip");
return;
}
var entry = {
resolve: resolve,
reject: reject,
timer: null
};
var waitLimit = typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : 15000;
entry.timer = setTimeout(function () {
var idx = ackQueue.indexOf(entry);
if (idx >= 0) ackQueue.splice(idx, 1);
reject(new Error("Таймаут ответа GRBL на команду: " + clean));
}, waitLimit);
ackQueue.push(entry);
sendLine(clean).catch(function (err) {
var idx = ackQueue.indexOf(entry);
if (idx >= 0) ackQueue.splice(idx, 1);
clearTimeout(entry.timer);
reject(err);
});
});
}
function requestImmediateStatus() {
if (port && port.writable) {
return sendRealtimeByte(0x3F).catch(function () {});
}
return Promise.resolve();
}
function startStatusPolling() {
stopStatusPolling();
pollTimer = setInterval(function () {
requestImmediateStatus();
}, 200);
}
function stopStatusPolling() {
if (pollTimer) {
clearInterval(pollTimer);
pollTimer = null;
}
}
async function connect() {
if (!("serial" in navigator)) {
throw new Error("Браузер не поддерживает Web Serial API. Используйте Google Chrome или Edge.");
}
if (port) await disconnect();
port = await navigator.serial.requestPort();
await port.open({ baudRate: 115200 });
if (window.LaserState && window.LaserState.machine) {
window.LaserState.machine.connected = true;
window.LaserState.machine.status = "Idle";
window.LaserState.machine.controllerName = "GRBL";
window.LaserState.machine.controllerVersion = "";
}
startReadLoop();
startStatusPolling();
emit("onConnection", { connected: true });
setTimeout(function () {
requestImmediateStatus();
sendLine("$I").catch(function () {});
sendLine("$$").catch(function () {});
}, 500);
}
async function disconnect() {
abortStreamFlag = true;
isStreaming = false;
flushAckQueue("Соединение закрыто");
stopStatusPolling();
readLoopActive = false;
if (reader) {
try { await reader.cancel(); } catch (e) {}
}
if (port) {
try { await port.close(); } catch (e) {}
port = null;
}
if (window.LaserState && window.LaserState.machine) {
window.LaserState.machine.connected = false;
window.LaserState.machine.status = "Disconnected";
window.LaserState.machine.aimOn = false;
window.LaserState.machine.controllerName = "GRBL";
window.LaserState.machine.controllerVersion = "";
}
emit("onConnection", { connected: false });
}
async function streamLines(linesArray, onProgress) {
if (!port || !port.writable) throw new Error("Сначала подключите станок по USB.");
if (isStreaming) throw new Error("Станок уже выполняет задание.");
isStreaming = true;
abortStreamFlag = false;
var total = linesArray.length;
try {
for (var i = 0; total > i; i++) {
if (abortStreamFlag) break;
var raw = String(linesArray.at(i) || "").trim();
var semiIdx = raw.indexOf(";");
if (semiIdx >= 0) raw = raw.slice(0, semiIdx).trim();
if (!raw) continue;
await sendCommandAndWait(raw, 900000);
if (typeof onProgress === "function") {
onProgress(i + 1, total);
}
}
} finally {
isStreaming = false;
abortStreamFlag = false;
}
}
async function softReset() {
abortStreamFlag = true;
isStreaming = false;
flushAckQueue("Аварийный стоп (0x18)");
if (!port || !port.writable) return false;
await sendRealtimeByte(0x21);
setTimeout(function () {
sendRealtimeByte(0x18).catch(function () {});
}, 120);
return true;
}
window.GrblDriver = {
connect: connect,
disconnect: disconnect,
isConnected: function () { return Boolean(port); },
isStreaming: function () { return isStreaming; },
sendLine: sendLine,
sendCommandAndWait: sendCommandAndWait,
requestImmediateStatus: requestImmediateStatus,
streamLines: streamLines,
pause: function () { return sendRealtimeByte(0x21); },
resume: function () { return sendRealtimeByte(0x7E); },
softReset: softReset,
on: function (eventName, fn) {
if (listeners[eventName] && typeof fn === "function") {
listeners[eventName].push(fn);
}
}
};
})();
