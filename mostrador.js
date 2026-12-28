// Editor de mostradores: desenha, deixa arrastar os itens e gera o arquivo para o relógio.
import { T, CHARS, build, rgb565 } from './face.js?v=5';

const FONTS = { forte: ['Forte', '800 1px system-ui'], redonda: ['Redonda', '700 1px ui-rounded, system-ui'], fina: ['Fina', '200 1px system-ui'],
  estreita: ['Estreita', '700 1px "Avenir Next Condensed", "Arial Narrow", sans-serif'], classica: ['Clássica', '700 1px ui-serif, Georgia, serif'], digital: ['Máquina', '700 1px ui-monospace, Menlo, monospace'] };
const KINDS = { time: 'Hora', hour: 'Só horas', minute: 'Só minutos', hands: 'Ponteiros', date: 'Data', steps: 'Passos', heart: 'Batimentos', battery: 'Bateria', ring: 'Anel da meta', text: 'Texto' };
const FIXED = ['hands', 'ring'];                                  // ficam no centro: só cor e espessura
const CLASH = { time: ['hour', 'minute'], hour: ['time'], minute: ['time'] };   // o relógio aceita cada número uma vez só
const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const it = (kind, x, y, size, color, font = 'forte', more) => ({ kind, x, y, size, color, font, ...more });
const NEW = { time: [50, 50, 24], hour: [50, 32, 30], minute: [50, 68, 30], hands: [50, 50, 5], date: [50, 26, 6], steps: [50, 74, 7], heart: [50, 84, 7], battery: [50, 12, 6], ring: [50, 50, 3], text: [50, 38, 7] };
const PRESETS = {
  Painel: { bg: { kind: 'color', c1: '#000000', c2: '#1b2a4a' }, items: [it('ring', 50, 50, 3.5, '#4dd6a5'), it('battery', 50, 13, 6, '#ffffff'), it('date', 50, 26, 6.5, '#4dd6a5'), it('time', 50, 46, 23, '#ffffff'), it('steps', 50, 68, 8, '#ffffff'), it('heart', 50, 82, 8, '#ff6b7a')] },
  Gigante: { bg: { kind: 'color', c1: '#000000', c2: '#000000' }, items: [it('hour', 50, 31, 27, '#ffffff'), it('minute', 50, 69, 27, '#ff7a3d'), it('date', 50, 50, 5, '#b8b8b8')] },
  Ponteiros: { bg: { kind: 'gradient', c1: '#16324f', c2: '#050b14' }, items: [it('date', 50, 70, 6, '#ffd27a', 'classica'), it('battery', 50, 28, 5, '#ffd27a'), it('hands', 50, 50, 5, '#ffffff')] },
  Calmo: { bg: { kind: 'gradient', c1: '#5b3f8c', c2: '#e07a5f' }, items: [it('time', 50, 44, 26, '#ffffff', 'fina'), it('date', 50, 66, 6.5, '#ffffff', 'redonda')] },
  Treino: { bg: { kind: 'color', c1: '#000000', c2: '#000000' }, items: [it('ring', 50, 50, 6, '#d7ff3d'), it('time', 50, 24, 13, '#ffffff', 'estreita'), it('heart', 50, 48, 19, '#ff5a5f', 'estreita'), it('steps', 50, 73, 12, '#d7ff3d', 'estreita')] },
};
export const SCREEN = { width: 466, height: 466, screen: 2, packed: true, slots: 1, room: 0 };
const clone = (o) => JSON.parse(JSON.stringify(o));
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const pen = (c) => c.getContext('2d', { willReadFrequently: true });
const round = (s) => s.screen === 2 || s.width === s.height;
const photos = new Map();
function photo(src) {
  if (photos.has(src)) return Promise.resolve(photos.get(src));
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => { photos.set(src, i); ok(i); }; i.onerror = () => no(new Error('não consegui abrir a foto')); i.src = src; });
}

/* ---- Desenho de cada item. Devolve a caixa e as peças; draw(c, i) desenha a imagem i da peça. ---- */
function digits(item, W) {
  const [, f] = FONTS[item.font] ?? FONTS.forte, c = pen(canvas(1, 1)), at = (px) => f.replace('1px', `${px}px`);
  c.font = at(100);
  const m = c.measureText('0123456789'), px = item.size * W / 100 / m.actualBoundingBoxAscent * 100;
  c.font = at(px);
  const w = Math.ceil(Math.max(...'0123456789'.split('').map((d) => c.measureText(d).width))) + 1, h = Math.ceil(item.size * W / 100) + 4;
  const ink = (c, s, x) => { c.font = at(px); c.fillStyle = item.color; c.textAlign = 'center'; c.fillText(s, x, h - 2); };
  return { w, h, ink, width: (s) => { c.font = at(px); return Math.ceil(c.measureText(s).width); },
    num: (type, x, now) => ({ type, x, y: 0, w, h, n: 14, now: 3 + now, flat: true, draw: (c, i) => ink(c, CHARS[i], w / 2) }) };
}
function icon(kind, s, color) {
  return (c) => {
    c.fillStyle = color; c.beginPath();
    if (kind === 'heart') { c.moveTo(s * .5, s * .92); c.bezierCurveTo(-s * .3, s * .42, s * .18, -s * .12, s * .5, s * .26); c.bezierCurveTo(s * .82, -s * .12, s * 1.3, s * .42, s * .5, s * .92); }
    else for (const [x, y, rx, ry] of [[.27, .42, .17, .23], [.27, .83, .13, .12], [.73, .26, .17, .23], [.73, .67, .13, .12]]) { c.moveTo((x + rx) * s, y * s); c.ellipse(x * s, y * s, rx * s, ry * s, 0, 0, 7); }
    c.fill();
  };
}
function shape(item, s, now) {
  const W = s.width, H = s.height, two = (v) => [v / 10 | 0, v % 10], k = item.kind;
  if (k === 'hands') {
    const R = Math.min(W, H) / 2, hand = (type, len, wide, angle, color) => {
      const w = Math.max(4, Math.round(wide / 2) * 2), turn = Math.min(225, Math.round(R * len)), h = Math.min(255, turn + Math.round(w * 1.1));
      return { type, x: W / 2, y: H / 2, w, h, n: 1, now: 0, flat: true, turn, angle, draw: (c) => { c.fillStyle = color; c.beginPath(); c.roundRect(w * .14, 0, w * .72, h, w * .36); c.fill(); c.beginPath(); c.arc(w / 2, Math.min(turn, h - w / 2), w / 2, 0, 7); c.fill(); } };
    }, t = item.size * W / 100;
    return { w: W, h: H, list: [hand(T.HOUR_HAND, .5, t, (now.h % 12 + now.m / 60) * 30, item.color), hand(T.MIN_HAND, .78, t * .72, now.m * 6, item.color), hand(T.SEC_HAND, .86, Math.max(4, t * .3), 200, '#ff5a4d')] };
  }
  if (k === 'ring') {
    const t = item.size * W / 100, r = Math.min(W, H) / 2 - t / 2 - 3;
    return { w: W, h: H, t, r, list: [{ type: T.STEP_GOAL, x: 0, y: 0, w: W, h: H, n: 11, now: 7, draw: (c, i) => { if (!i) return; c.strokeStyle = item.color; c.lineWidth = t; c.lineCap = 'round'; c.beginPath(); c.arc(W / 2, H / 2, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * i / 10); c.stroke(); } }] };
  }
  if (k === 'battery') {
    const h = Math.round(item.size * W / 100), w = Math.round(h * 2), l = Math.max(2, h * .1);
    return { w, h, list: [{ type: T.BATTERY, x: 0, y: 0, w, h, n: 5, now: 3, draw: (c, i) => { c.strokeStyle = c.fillStyle = item.color; c.lineWidth = l; c.beginPath(); c.roundRect(l / 2, l / 2, w - l * 3, h - l, h * .25); c.stroke(); c.fillRect(w - l * 1.6, h * .32, l * 1.4, h * .36); if (i) { c.beginPath(); c.roundRect(l * 2, l * 2, (w - l * 6) * i / 4, h - l * 4, h * .1); c.fill(); } } }] };
  }
  const d = digits(item, W);
  if (k === 'text') { const w = d.width(item.text || ' ') + 4; return { w, h: Math.ceil(d.h * 1.35), list: [], paint: (c) => d.ink(c, item.text, w / 2) }; }
  const list = [], pair = (type, x, v) => two(v).forEach((n, i) => list.push(d.num(type + i, x + i * d.w, n)));
  if (k === 'hour') { pair(T.HOUR, 0, now.h); return { w: d.w * 2, h: d.h, list }; }
  if (k === 'minute') { pair(T.MIN, 0, now.m); return { w: d.w * 2, h: d.h, list }; }
  if (k === 'time') {
    const g = Math.ceil(d.w * .5), r = Math.max(1.5, d.w * .11);
    pair(T.HOUR, 0, now.h); pair(T.MIN, d.w * 2 + g, now.m);
    list.push({ type: T.COLON, x: d.w * 2, y: 0, w: g, h: d.h, n: 1, now: 0, flat: true, draw: (c) => { c.fillStyle = item.color; for (const y of [.33, .69]) { c.beginPath(); c.arc(g / 2, d.h * y, r, 0, 7); c.fill(); } } });
    return { w: d.w * 4 + g, h: d.h, list };
  }
  if (k === 'date') {
    const w = Math.max(...DAYS.map((x) => d.width(x))) + 2, g = Math.ceil(d.w * .6), sl = d.width('/') + 2, low = Math.ceil(d.h * .25);
    list.push({ type: T.WEEK, x: 0, y: 0, w, h: d.h + low, n: 14, now: 7 + now.week, flat: true, draw: (c, i) => d.ink(c, DAYS[i % 7], w / 2) });
    pair(T.DAY, w + g, now.day); list.push({ type: T.SLASH, x: w + g + d.w * 2, y: 0, w: sl, h: d.h, n: 1, now: 0, flat: true, draw: (c) => d.ink(c, '/', sl / 2) }); pair(T.MONTH, w + g + d.w * 2 + sl, now.month);
    return { w: w + g + d.w * 4 + sl, h: d.h + low, list };
  }
  const heart = k === 'heart', i = d.h - 4, x = i + Math.ceil(d.w * .5), sample = heart ? [0, 7, 2] : [0, 7, 4, 3, 2];
  list.push({ type: heart ? T.HEART_ICON : T.STEP_ICON, x: 0, y: 2, w: i, h: i, n: 1, now: 0, draw: icon(k, i, item.color) });
  sample.forEach((n, j) => list.push(d.num((heart ? T.HEART : T.STEPS) + j, x + j * d.w, n)));
  return { w: x + sample.length * d.w, h: d.h, list };
}

/** Diminui o que for mais largo que a tela. */
function sized(item, s, now) {
  let fit = item, f = shape(item, s, now);
  while (!FIXED.includes(item.kind) && f.w > s.width * .98 && fit.size > 1) { fit = { ...fit, size: fit.size * .94 }; f = shape(fit, s, now); }
  return { size: fit.size, f };
}

/** Desenha tudo. Devolve o fundo, a prévia e as peças já no lugar. */
function compose(state, s) {
  const W = s.width, H = s.height, d = new Date(), now = { h: 10, m: 9, week: d.getDay(), day: d.getDate(), month: d.getMonth() + 1 };
  const back = canvas(W, H), b = pen(back), bg = state.bg, pieces = [], boxes = [];
  b.fillStyle = bg.kind === 'photo' ? '#000' : bg.c1;
  b.fillRect(0, 0, W, H);
  if (bg.kind === 'gradient') {   // linha a linha, cada uma de uma cor só: o degradê do navegador é granulado e pesa 15 vezes mais
    const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), a = rgb(bg.c1), z = rgb(bg.c2);
    for (let y = 0; y < H; y++) { b.fillStyle = `rgb(${a.map((v, i) => Math.round(v + (z[i] - v) * y / (H - 1)))})`; b.fillRect(0, y, W, 1); }
  }
  const p = bg.kind === 'photo' && photos.get(bg.photo);
  if (p) { const z = Math.max(W / p.width, H / p.height); b.drawImage(p, (W - p.width * z) / 2, (H - p.height * z) / 2, p.width * z, p.height * z); b.fillStyle = `rgba(0,0,0,${bg.dim ?? .3})`; b.fillRect(0, 0, W, H); }
  for (const item of state.items) {
    const { f } = sized(item, s, now);
    const fixed = FIXED.includes(item.kind), x = fixed ? 0 : Math.round(Math.min(W - f.w, Math.max(0, item.x * W / 100 - f.w / 2))), y = fixed ? 0 : Math.round(Math.min(H - f.h, Math.max(0, item.y * H / 100 - f.h / 2)));
    boxes.push({ item, x, y, w: f.w, h: f.h, fixed });
    if (item.kind === 'ring') { b.save(); b.globalAlpha = .22; b.strokeStyle = item.color; b.lineWidth = f.t; b.beginPath(); b.arc(W / 2, H / 2, f.r, 0, 7); b.stroke(); b.restore(); }
    if (f.paint) { b.save(); b.translate(x, y); f.paint(b); b.restore(); }
    for (const q of f.list) pieces.push({ ...q, x: q.x + (q.turn ? 0 : x), y: q.y + (q.turn ? 0 : y), box: boxes.at(-1) });
  }
  const show = canvas(W, H), c = pen(show);
  c.drawImage(back, 0, 0);
  // o relógio desenha na ordem dos códigos, com os ponteiros por cima
  for (const q of [...pieces].sort((a, z) => !!a.turn - !!z.turn || a.type - z.type)) {
    c.save();
    if (q.turn) { c.translate(q.x, q.y); c.rotate(q.angle * Math.PI / 180); c.translate(-q.w / 2, -q.turn); } else c.translate(q.x, q.y);
    q.draw(c, q.now); c.restore();
  }
  return { back, show, pieces, boxes };
}

function average(px) { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < px.length; i += 16) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; } return [r / n, g / n, b / n]; }
/** Junta pixels vizinhos na horizontal, para a foto pesar menos. */
function coarse(px, w, k) {
  if (k < 2) return px;
  for (let y = 0; y < px.length; y += w * 4) for (let x = 0; x < w; x += k) {
    const n = Math.min(k, w - x);
    for (let j = 0; j < 3; j++) { let v = 0; for (let i = 0; i < n; i++) v += px[y + (x + i) * 4 + j]; for (let i = 0; i < n; i++) px[y + (x + i) * 4 + j] = v / n; }
  }
  return px;
}
/**
 * Gera um arquivo de até limit bytes. Primeiro simplifica a foto; se não bastar, diminui os números maiores,
 * que são o que mais pesa. Muda o tamanho dos itens em state e devolve em cut os que mudaram.
 */
export function fitted(state, s, id, limit) {
  const cut = new Set(), now = { h: 10, m: 9, week: 0, day: 1, month: 1 };
  const weigh = (item) => { const { size, f } = sized(item, s, now), q = f.list.find((q) => q.n === 14 && q.type !== T.WEEK); return { item, size, bytes: q ? q.w * q.h * 28 : 0 }; };
  const was = new Map(state.items.map((x) => [x, sized(x, s, now).size])), isPhoto = state.bg.kind === 'photo';
  let k = isPhoto ? 1 : 3;
  for (let turn = 0; turn < 40; turn++) {
    const bytes = file(state, s, id, k);
    if (bytes.length <= limit) return { bytes, cut: [...cut] };
    if (k < 3) { k++; continue; }
    let over = bytes.length - limit;
    while (over > 0) {
      // com foto, nenhum número perde mais de 40% antes de a foto ficar mais simples
      const top = state.items.map(weigh).filter((x) => x.bytes && x.size > Math.max(4, isPhoto && k < 10 ? was.get(x.item) * .6 : 0)).sort((a, b) => b.bytes - a.bytes)[0];
      if (!top && isPhoto && k < 10) { k++; break; }
      if (!top) throw new Error('não coube no relógio. Tire um item ou troque a foto por uma cor');
      top.item.size = Math.max(4, Math.round(top.size * .95 * 4) / 4 - .25); cut.add(top.item);
      over -= top.bytes - weigh(top.item).bytes;
    }
  }
  throw new Error('não coube no relógio. Tire um item');
}
function file(state, s, id, k) {
  const { back, show, pieces } = compose(state, s), W = s.width, H = s.height, b = pen(back), all = (c) => pen(c).getImageData(0, 0, W, H).data;
  const parts = [{ type: T.BACK, x: 0, y: 0, w: W, h: H, frames: [rgb565(state.bg.kind === 'photo' ? coarse(all(back), W, k) : all(back))] }], tones = new Map();
  for (const q of pieces) {
    // Números usam uma cor média de fundo, para os algarismos iguais dividirem as mesmas imagens e o arquivo ficar menor.
    const x = q.turn ? q.x - q.w / 2 : q.x, y = q.turn ? q.y - q.h / 2 : q.y, box = q.turn ? { x, y, w: q.w, h: q.h } : q.box;
    if (q.flat && !tones.has(q.box)) tones.set(q.box, average(b.getImageData(box.x, box.y, box.w, box.h).data));
    const under = q.flat ? null : b.getImageData(x, y, q.w, q.h).data, tone = tones.get(q.box), frames = [];
    for (let i = 0; i < q.n; i++) {
      const c = pen(canvas(q.w, q.h)); q.draw(c, i);
      const px = c.getImageData(0, 0, q.w, q.h).data;
      for (let o = 0; o < px.length; o += 4) {
        const a = px[o + 3]; if (a < 10) { px[o + 3] = 0; continue; }
        for (let j = 0; j < 3; j++) px[o + j] = px[o + j] * a / 255 + (under ? under[o + j] : tone[j]) * (1 - a / 255);
        px[o + 3] = 255;
      }
      frames.push(rgb565(px, true));
    }
    parts.push({ type: q.type, x: q.x, y: q.y, w: q.w, h: q.h, frames, turn: q.turn });
  }
  const mini = canvas(W, H), m = pen(mini);
  m.fillStyle = '#000'; m.fillRect(0, 0, W, H);
  if (round(s)) { m.beginPath(); m.ellipse(W / 2, H / 2, W / 2, H / 2, 0, 0, 7); m.clip(); }
  m.drawImage(show, 0, 0);
  const px = state.bg.kind === 'photo' ? coarse(all(mini), W, Math.max(3, k)) : all(mini); if (state.bg.kind === 'photo') for (let i = 0; i < px.length; i++) if (i % 4 < 3) px[i] &= 0xe0;   // a miniatura da lista não precisa de tantas cores
  parts.push({ type: T.PREVIEW, x: 0, y: 0, w: W, h: H, frames: [rgb565(px)] });
  return build({ id, w: W, h: H, screen: s.screen, packed: s.packed }, parts);
}

/* ---- Tela do editor ---- */
const read = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) k.startsWith('aria') || k === 'for' ? e.setAttribute(k, v) : e[k] = v; e.append(...kids); return e; };

export function editor(root, say) {
  let screen = { ...SCREEN, ...read('tela', {}) }, state = read('mostrador', null) ?? clone(PRESETS.Painel), sel = null, view, drag, queued, later;
  const stage = h('canvas', { id: 'stage', tabIndex: 0, 'aria-label': 'Prévia do mostrador. Toque num item e arraste, ou use as setas.' }), add = h('div', { className: 'chips' }), panel = h('div'), back = h('div'), models = h('div', { className: 'faces' }), mine = h('div', { className: 'faces' }), meter = h('p', { className: 'hint' }), mineBox = h('section', {}, h('h3', { textContent: 'Já enviados' }), mine);
  root.replaceChildren(h('div', { id: 'stagebox' }, stage), meter, panel, h('section', {}, h('h3', { textContent: 'Mostrar' }), add), h('section', {}, h('h3', { textContent: 'Fundo' }), back), h('section', {}, h('h3', { textContent: 'Modelos' }), models), mineBox);

  function paint() {
    queued = 0; view = compose(state, screen);
    stage.width = screen.width; stage.height = screen.height; stage.style.borderRadius = round(screen) ? '50%' : '16%';
    const c = pen(stage); c.drawImage(view.show, 0, 0);
    const box = view.boxes.find((x) => x.item === sel);
    if (box && !box.fixed) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.setLineDash([8, 6]); c.strokeRect(box.x - 5, box.y - 5, box.w + 10, box.h + 10); c.strokeStyle = '#000'; c.lineDashOffset = 7; c.strokeRect(box.x - 5, box.y - 5, box.w + 10, box.h + 10); }
  }
  const redraw = () => { queued ||= requestAnimationFrame(paint); };
  const keep = () => { clearTimeout(later); later = setTimeout(fit, 500); return write('mostrador', state); };
  const limit = () => Math.min(screen.room ? screen.room * .98 : 700000, screen.limit ?? Infinity);
  /** O que está na prévia sempre cabe no relógio. */
  function fit(id = 1) {
    clearTimeout(later);
    try {
      const { bytes, cut } = fitted(state, screen, id, limit());
      meter.textContent = cut.length ? `Diminuí para caber no relógio: ${new Intl.ListFormat('pt-BR').format(cut.map((x) => KINDS[x.kind].toLowerCase()))}.` : 'Toque num item para mudar e arraste para mover.';
      if (cut.length) { write('mostrador', state); showPanel(); redraw(); }
      return bytes;
    } catch (e) { meter.textContent = e.message[0].toUpperCase() + e.message.slice(1) + '.'; if (id !== 1) throw e; }
  }
  const field = (label, input) => h('label', { className: 'field' }, h('span', { textContent: label }), input);
  const range = (min, max, step, value, on) => h('input', { type: 'range', min, max, step, value, oninput: (e) => { on(+e.target.value); redraw(); }, onchange: keep });
  const color = (value, on) => h('input', { type: 'color', value, oninput: (e) => { on(e.target.value); redraw(); }, onchange: keep });
  const chip = (text, on, click) => h('button', { type: 'button', textContent: text, 'aria-pressed': String(on), onclick: click });

  function pick(item) { sel = item; showPanel(); redraw(); }
  function showPanel() {
    panel.replaceChildren(); if (!sel) return;
    const o = sel, big = o.kind === 'ring' || o.kind === 'hands', rows = [];
    if (o.kind === 'text') rows.push(field('Texto', h('input', { type: 'text', maxLength: 24, value: o.text, oninput: (e) => { o.text = e.target.value; redraw(); }, onchange: keep })));
    rows.push(field(big ? 'Espessura' : 'Tamanho', range(big ? 1.5 : 4, big ? 9 : 45, .5, o.size, (v) => { o.size = v; })), field('Cor', color(o.color, (v) => { o.color = v; })));
    if (!big && o.kind !== 'battery') rows.push(field('Letra', h('select', { onchange: (e) => { o.font = e.target.value; keep(); redraw(); } }, ...Object.entries(FONTS).map(([k, [name]]) => h('option', { value: k, textContent: name, selected: k === o.font })))));
    panel.append(h('section', {}, h('div', { className: 'top' }, h('h3', { textContent: KINDS[o.kind] }), h('button', { type: 'button', className: 'link', textContent: 'Remover', onclick: () => toggle(o.kind, o) })), ...rows));
  }
  function toggle(kind, item = state.items.find((x) => x.kind === kind)) {
    if (item && (kind !== 'text' || item === sel)) { state.items = state.items.filter((x) => x !== item); sel = null; }
    else {
      state.items = state.items.filter((x) => !CLASH[kind]?.includes(x.kind));
      const [x, y, size] = NEW[kind]; sel = it(kind, x, y, size, state.items.find((x) => x.kind !== 'ring')?.color ?? '#ffffff', 'forte', kind === 'text' ? { text: 'Bruno' } : undefined);
      state.items.push(sel);
    }
    keep(); controls();
  }
  function controls() {
    add.replaceChildren(...Object.entries(KINDS).map(([k, name]) => chip(k === 'text' ? '+ Texto' : name, k !== 'text' && state.items.some((x) => x.kind === k), () => toggle(k, k === 'text' ? null : undefined))));
    const bg = state.bg, mode = (k) => () => { bg.kind = k; keep(); controls(); };
    const pickPhoto = h('input', { type: 'file', accept: 'image/*', onchange: async (e) => { const f = e.target.files[0]; if (f) await loadPhoto(f); } });
    back.replaceChildren(h('div', { className: 'chips' }, chip('Cor', bg.kind === 'color', mode('color')), chip('Degradê', bg.kind === 'gradient', mode('gradient')), chip('Foto', bg.kind === 'photo', mode('photo'))),
      ...(bg.kind === 'photo' ? [field('Escolher foto', pickPhoto), field('Escurecer', range(0, .8, .05, bg.dim ?? .3, (v) => { bg.dim = v; }))] : [field(bg.kind === 'color' ? 'Cor' : 'Em cima', color(bg.c1, (v) => { bg.c1 = v; })), ...(bg.kind === 'gradient' ? [field('Embaixo', color(bg.c2, (v) => { bg.c2 = v; }))] : [])]));
    showPanel(); redraw();
  }
  async function loadPhoto(f) {
    const url = URL.createObjectURL(f);
    try {
      const p = await photo(url), W = screen.width, H = screen.height, c = canvas(W, H), z = Math.max(W / p.width, H / p.height);
      pen(c).drawImage(p, (W - p.width * z) / 2, (H - p.height * z) / 2, p.width * z, p.height * z);
      state.bg.photo = c.toDataURL('image/jpeg', .85); await photo(state.bg.photo);
      if (!keep()) say('A foto não coube na memória do navegador. Ela vale até você fechar a página.', 'bad');
      redraw();
    } catch (e) { say(e.message, 'bad'); } finally { photos.delete(url); URL.revokeObjectURL(url); }
  }
  async function use(next) { state = clone(next); sel = null; if (state.bg.photo) await photo(state.bg.photo).catch(() => {}); keep(); controls(); root.scrollIntoView({ block: 'start' }); }
  const small = (s) => { const c = canvas(144, 144); pen(c).drawImage(s, 0, 0, 144, 144); return c; };
  const thumb = (name, pic, on) => { pic.style.borderRadius = round(screen) ? '50%' : '16%'; return h('button', { type: 'button', onclick: on }, pic, h('span', { textContent: name })); };
  function lists() {
    models.replaceChildren(...Object.entries(PRESETS).map(([name, p]) => thumb(name, small(compose(p, screen).show), () => use(p))));
    const sent = read('mostradores', []); mineBox.hidden = !sent.length;
    mine.replaceChildren(...sent.map((x) => thumb(new Date(x.at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }), h('img', { src: x.pic, alt: '' }), () => use(x.state))));
  }

  const spot = (e) => { const r = stage.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * screen.width, (e.clientY - r.top) / r.height * screen.height]; };
  const move = (dx, dy) => { sel.x = Math.min(100, Math.max(0, sel.x + dx)); sel.y = Math.min(100, Math.max(0, sel.y + dy)); redraw(); };
  stage.onpointerdown = (e) => {
    const [x, y] = spot(e), far = (b) => Math.hypot(x - b.x - b.w / 2, (y - b.y - b.h / 2) * 3), hit = view.boxes.filter((b) => !b.fixed && x > b.x - 14 && x < b.x + b.w + 14 && y > b.y - 14 && y < b.y + b.h + 14).sort((a, b) => far(a) - far(b))[0] ?? view.boxes.findLast((b) => b.fixed);
    if (hit?.item !== sel) pick(hit?.item ?? null);
    if (hit && !hit.fixed) { drag = [x, y]; stage.setPointerCapture(e.pointerId); }
  };
  stage.onpointermove = (e) => {
    if (!drag) return;
    const [x, y] = spot(e); move((x - drag[0]) / screen.width * 100, (y - drag[1]) / screen.height * 100); drag = [x, y];
  };
  stage.onpointerup = stage.onpointercancel = () => { if (drag && sel && Math.abs(sel.x - 50) < 2) { sel.x = 50; redraw(); } drag = null; keep(); };   // encaixa no centro
  stage.onkeydown = (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d && sel) { e.preventDefault(); move(...d); keep(); } };

  (state.bg.photo ? photo(state.bg.photo).catch(() => {}) : Promise.resolve()).then(() => { controls(); lists(); fit(); });
  return {
    /** O relógio disse o tamanho da tela. */
    setScreen(s) { if (s.width && s.height) { screen = { ...SCREEN, ...s }; if (screen.width === s.width) screen.limit = read('tela', {}).limit; write('tela', { ...s, limit: screen.limit }); controls(); lists(); } },
    /** O relógio recusou este tamanho: daqui em diante, faz menor. */
    refused(size) { screen.limit = Math.floor(size * .8); write('tela', { ...read('tela', {}), limit: screen.limit }); },
    file() { const id = 80000000 + Math.floor(Date.now() / 1000) % 9000000; return { id, bytes: fit(id) }; },
    /** Guarda na lista dos enviados e devolve a imagem pequena. */
    sent(id) {
      const c = small(compose(state, screen).show), pic = c.toDataURL('image/jpeg', .8), list = [{ id, at: Date.now(), pic, state: clone(state) }, ...read('mostradores', [])].slice(0, 12);
      while (!write('mostradores', list) && list.length > 1) list.pop();
      lists(); return pic;
    },
  };
}
