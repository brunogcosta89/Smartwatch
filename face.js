// Monta o arquivo de mostrador do QCY Watch GT. Sem tela nem Bluetooth aqui, para poder testar fora do navegador.
// Formato: cabeçalho de 24 bytes, uma ficha de 24 bytes por elemento, dois zeros e as imagens em RGB565.

/** Códigos dos elementos. O relógio escolhe a imagem certa de cada um conforme o valor do momento. */
export const T = { HOUR_HAND: 1, MIN_HAND: 2, SEC_HAND: 3, COLON: 7, BATTERY: 8, PREVIEW: 10, SLASH: 14, WEEK: 15, BACK: 17, HEART_ICON: 18, STEP_ICON: 24,
  STEP_GOAL: 32, HEART: 35, STEPS: 38, HOUR: 57, MIN: 59, MONTH: 63, DAY: 65 };
/** Ordem fixa das 14 imagens de um número. */
export const CHARS = '-./0123456789:';
// Ponteiros e estes números o relógio só lê sem compressão.
const raw = (t) => t <= 3 || (t >= 35 && t <= 46) || t >= 52;

/** RGBA opaco para RGB565. Preto puro é transparente para o relógio; keep evita que um pixel escuro suma. */
export function rgb565(rgba, keep = false) {
  const out = new Uint8Array(rgba.length / 2);
  for (let i = 0, o = 0; i < rgba.length; i += 4, o += 2) {
    let v = 0;
    if (rgba[i + 3]) { v = rgba[i] >> 3 << 11 | rgba[i + 1] >> 2 << 5 | rgba[i + 2] >> 3; if (!v && keep) v = 0x0841; }
    out[o] = v >> 8; out[o + 1] = v;
  }
  return out;
}

/** Compressão por linha: grupos {quantos, repetição, cores}. */
export function pack(px, w, h) {
  const body = [], table = new Uint8Array(4 + h * 4), view = new DataView(table.buffer);
  for (let y = 0; y < h; y++) {
    view.setUint32(4 + y * 4, h * 4 + body.length, true);
    let head = -1;
    for (let x = 0; x < w;) {
      const p = (y * w + x) * 2;
      let run = 1;
      while (x + run < w && run < 255 && px[p] === px[p + run * 2] && px[p + 1] === px[p + run * 2 + 1]) run++;
      if (head < 0 || body[head + 1] !== run || run > 127 || body[head] === 255) { head = body.length; body.push(0, run); }
      body[head]++; body.push(px[p], px[p + 1]);
      x += run;
    }
  }
  view.setUint32(0, h * 4 + body.length, true);
  const out = new Uint8Array(table.length + body.length);
  out.set(table); out.set(body, table.length);
  return out;
}

export function crc32(bytes) {
  let c = ~0;
  for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c >>> 0;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * parts: [{type, x, y, w, h, frames: [Uint8Array RGB565], turn?}]. Em ponteiros, x e y são o centro do giro
 * e turn é a distância do topo da imagem até ele.
 */
export function build({ id, w, h, screen, packed }, parts) {
  parts = [...parts].sort((a, b) => a.type - b.type);
  const blobs = [], start = 24 + parts.length * 24 + 2;
  let size = start;
  const at = parts.map((p) => {
    if (blobs.length && parts.filter((q) => q.type === p.type).length > 1) throw new Error(`elemento ${p.type} repetido`);
    if (p.frames.some((f) => f.length !== p.w * p.h * 2)) throw new Error(`imagem do elemento ${p.type} com tamanho errado`);
    const frames = packed && !raw(p.type) ? p.frames.map((f) => pack(f, p.w, p.h)) : p.frames;
    const data = new Uint8Array(frames.reduce((s, f) => s + f.length, 0));
    let o = 0; for (const f of frames) { data.set(f, o); o += f.length; }
    const old = blobs.find((b) => same(b.data, data));   // algarismos iguais dividem as mesmas imagens
    if (old) return old.at;
    blobs.push({ at: size, data }); size += data.length;
    return size - data.length;
  });
  const out = new Uint8Array(size), v = new DataView(out.buffer);
  v.setUint32(0, id, true); v.setUint32(4, size - 24, true);
  v.setUint16(12, w, true); v.setUint16(14, h, true);
  out.set([screen, 1, 255, packed ? 2 : 255, 255, 255, 255, 255], 16);
  parts.forEach((p, i) => {
    const e = 24 + i * 24;
    v.setUint16(e, p.type, true); v.setUint16(e + 2, p.w, true); v.setUint32(e + 4, at[i], true);
    v.setUint16(e + 8, p.h, true); v.setUint16(e + 10, p.x, true); v.setUint16(e + 12, p.y, true);
    out[e + 16] = p.frames.length;
    if (p.turn !== undefined) {
      if (p.w > 255 || p.h > 255 || p.turn > 255) throw new Error('ponteiro grande demais');
      out.set([p.h, p.turn, p.w], e + 21);
    } else if (p.x < 0 || p.y < 0 || p.x + p.w > w || p.y + p.h > h) throw new Error(`elemento ${p.type} fora da tela`);
  });
  for (const b of blobs) out.set(b.data, b.at);
  v.setUint32(8, crc32(out.subarray(24)), true);
  return out;
}
