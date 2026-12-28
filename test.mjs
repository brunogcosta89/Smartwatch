// node test.mjs: confere o arquivo de mostrador e o envio, com um relógio de mentira.
import assert from 'node:assert/strict';
import { build, pack, crc32, rgb565, T } from './face.js';

function unpack(b, w, h) {
  const v = new DataView(b.buffer, b.byteOffset), out = [];
  assert.equal(v.getUint32(0, true), b.length - 4);
  for (let y = 0; y < h; y++) {
    let i = 4 + v.getUint32(4 + y * 4, true), n = 0;
    while (n < w) { const count = b[i], run = b[i + 1]; i += 2; for (let c = 0; c < count; c++, i += 2) for (let r = 0; r < run; r++, n++) out.push(b[i], b[i + 1]); }
    assert.equal(n, w);
  }
  return Uint8Array.from(out);
}
const W = 300, H = 4, px = new Uint8Array(W * H * 2).map((_, i) => (i < W * 2 ? 7 : i < W * 4 ? (i * 31) >> 3 : i % 14 < 6 ? 9 : 1));
assert.deepEqual(unpack(pack(px, W, H), W, H), px);
assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
assert.deepEqual([...rgb565([255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 0], true)], [0xf8, 0, 0x08, 0x41, 0, 0]);

const digit = Array.from({ length: 14 }, (_, i) => new Uint8Array(8).fill(i));
const part = (type, x) => ({ type, x, y: 0, w: 2, h: 2, frames: digit });
const f = build({ id: 80000001, w: 10, h: 10, screen: 2, packed: true }, [part(T.HOUR + 1, 2), part(T.HOUR, 0), { type: T.BACK, x: 0, y: 0, w: 10, h: 10, frames: [new Uint8Array(200)] }]);
const v = new DataView(f.buffer);
assert.equal(v.getUint32(0, true), 80000001); assert.equal(v.getUint32(4, true), f.length - 24); assert.equal(v.getUint32(8, true), crc32(f.subarray(24)));
assert.deepEqual([0, 1, 2].map((i) => v.getUint16(24 + i * 24, true)), [17, 57, 58]);            // em ordem crescente
assert.equal(v.getUint32(24 + 24 + 4, true), v.getUint32(24 + 48 + 4, true));                     // algarismos iguais, um só bloco
assert.equal(v.getUint32(24 + 4, true), 24 + 72 + 2);
assert.throws(() => build({ id: 1, w: 3, h: 3, screen: 2, packed: true }, [part(T.HOUR, 2)]), /fora da tela/);

/* ---- Envio ---- */
function fake({ limit = Infinity, again = 0, max = 244, slots = 2, small = false, only = '', cut = Infinity } = {}) {
  const got = [], log = [], songs = []; let audio = 0; let tries = again, size;
  const chr = () => Object.assign(new EventTarget(), { startNotifications: async () => {}, readValue: async () => new DataView(new ArrayBuffer(15)) });
  const n = chr(), w = chr(), n2 = chr(), w2 = chr(), dev = new EventTarget();
  w2.readValue = async () => { const b = new DataView(new ArrayBuffer(20)); b.setUint16(0, max); return b; };
  const say = (...b) => setTimeout(() => { n.value = new DataView(Uint8Array.from(b).buffer); n.dispatchEvent(new Event('characteristicvaluechanged')); }, 0);
  w.writeValueWithResponse = async (d) => {
    log.push([...d].map((b) => b.toString(16).padStart(2, '0')).join(''));
    if (d[0] !== 0x26) return;
    if (d[1] === 1) say(0x26, 1, 0, 0, 0, 0, 1, 210, 1, 210, 2, 0, 32, 0, 0, 2, slots);
    if (d[1] === 5) say(0x26, 5, d[2], ...(d[2] === 1 ? [255, 255, 255, 255] : [0, 0, 0, 9]));
    if (d[1] === 6) say(0x26, 6, d[2]);
    if (d[1] === 2) { got.length = 0; say(0x26, 2); }
    if (d[1] === 3) say(0x26, 3, got.length * 241 > limit ? 2 : 0);
  };
  const take = async (d) => {
    if (d[0] === 0x3a) { songs.push([...d]); return; }
    if (d[0] === 0x38) { if (d[1] === 2) { audio = 1; return say(0x38, 2, 1); } return say(0x38, 1, ...new TextEncoder().encode('QCY Watch'.padEnd(20, '\0')), 1, 2, 3, 4, 5, 6, audio, audio, 0); }
    if (small && d.length > 20) throw 'longo demais';                                              // o Bluefy rejeita com texto puro
    if (d.length > cut) return;                                                                    // o iPhone descarta em silêncio
    const i = d[1] << 8 | d[2]; if (!i) size = d.length - 3;
    if (tries && i === 20) { tries--; return say(0x26, 3, 3, 0, 5); }                               // "repita desde o 5"
    got[i] = d.slice(3);
    if (((i + 1) * size >> 12) !== (i * size >> 12)) say(0x26, 3, 4);
  };
  w2.writeValueWithResponse = only === 'quick' ? async () => { throw 'Writing is not permitted.'; } : take;
  if (only) { w2.writeValueWithoutResponse = only === 'quick' ? take : async () => { throw 'recusado'; }; }
  dev.gatt = { connected: true, disconnect() {}, connect: async () => ({ getPrimaryService: async (s) => ({ getCharacteristic: async (c) => (c.includes('33f1') ? w : c.includes('33f2') ? n : c.includes('34f1') ? w2 : n2) }) }) };
  Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => dev } }, configurable: true });
  return { log, songs, file: () => Uint8Array.from(got.flatMap((x) => [...x])) };
}
const { Watch } = await import('./watch.js');
const big = Uint8Array.from({ length: 20000 }, (_, i) => i * 7);
for (const how of [{}, { again: 1 }, { small: true }, { max: 20 }, { slots: 1 }, { only: 'quick' }, { only: 'slow' }, { only: 'quick', cut: 182 }]) {
  const sim = fake(how), watch = new Watch(); let pct = 0;
  await watch.connect();
  const face = await watch.face();
  assert.deepEqual([face.width, face.height, face.screen, face.packed, face.slots, face.room], [466, 466, 2, true, how.slots ?? 2, 0x200000]);
  await watch.sendFace(big, face, (p) => { pct = p; });
  assert.deepEqual(sim.file(), big, JSON.stringify(how)); assert.equal(pct, 100);
  assert.equal(sim.log.includes('260601'), how.slots !== 1);                                       // usa o espaço vazio
}
fake(); const w = new Watch(); await w.connect();
await assert.rejects(w.sendFace(big, { slots: 1, room: 100 }, () => {}), /grande demais/);
fake({ limit: 9000 }); const w3 = new Watch(); await w3.connect();
await assert.rejects(w3.sendFace(big, { slots: 1, room: 0 }, () => {}), (e) => e.tooBig);      // o relógio também pode recusar no fim
for (const only of ['', 'quick', 'slow']) {
  fake({ only }); const w4 = new Watch(); await w4.connect();
  assert.deepEqual(await w4.audio(), { name: 'QCY Watch', on: false, paired: false });
  await w4.audioOn();
  assert.deepEqual(await w4.audio(), { name: 'QCY Watch', on: true, paired: true });
}
for (const only of ['', 'quick', 'slow']) {
  const sim = fake({ only }), w4 = new Watch(); await w4.connect();
  await w4.song('a'.repeat(51) + 'ção');                                                           // o "ç" não cabe inteiro
  assert.deepEqual(sim.songs, [[0x3a, 1, 1, 255, 50, ...Array(8).fill(255)], [0x3a, 6, 51, ...Array(51).fill(97)], [0x3a, 0xfa]]);
}
const s5 = fake({ only: 'quick' }), w5 = new Watch(); await w5.connect();
await w5.song('oi', { volume: true, time: true });
assert.deepEqual(s5.log.slice(-3), ['d10c01', 'd10e64', 'd10d32']);
assert.deepEqual(s5.songs[0], [0x3a, 1, 1, 255, 50, 0, 0, 0, 200, 0, 0, 0, 30]);
await w5.song('oi', { main: true });
assert.deepEqual(s5.log.slice(-2), ['3a06026f69', '3afa']);
console.log('ok');

