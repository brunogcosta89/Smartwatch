// Decodifica o histórico guardado no relógio. Sem Bluetooth aqui, para poder testar fora do navegador.

const u16 = (f, i) => f[i] << 8 | f[i + 1];
const dateOk = (f, i) => {
  if (f.length < i + 4) return false;
  const y = u16(f, i);
  return y >= 2015 && y < 2100 && f[i + 2] >= 1 && f[i + 2] <= 12 && f[i + 3] >= 1 && f[i + 3] <= 31;
};
const at = (f, i, minutes) => new Date(u16(f, i), f[i + 2] - 1, f[i + 3], 0, minutes);
const STAGES = ['deep', 'light', 'awake', 'rem'];

/** Pedidos de histórico: bytes enviados, códigos das respostas e começo da resposta final. */
export const REQUESTS = {
  heart: { send: [0xf7, 0xfa], codes: [0xf7], end: [0xf7, 0xfd] },
  steps: { send: [0xb2, 0xfa], codes: [0xb2], end: [0xb2, 0xfd] },
  sleep: { send: [0x31, 0x01], codes: [0x31, 0x32], end: [0x31, 0x02] },
  oxygen: { send: [0x34, 0xfa], codes: [0x34], end: [0x34, 0xfa, 0xfd] },
  stress: { send: [0x44, 0xfa], codes: [0x44], end: [0x44, 0xfa, 0xfd] },
};
export const startsWith = (f, start) => start.every((b, i) => f[i] === b);

// Um valor a cada dez minutos; o último é o da hora indicada.
function tenMinutes(f, dateAt, first, step, read) {
  if (!dateOk(f, dateAt)) return [];
  const out = [];
  for (let i = 0; i < 12 && first + i * step < f.length; i++) {
    const value = read(first + i * step);
    if (value !== null) out.push({ at: at(f, dateAt, f[dateAt + 4] * 60 - (11 - i) * 10), value });
  }
  return out;
}

const decoders = {
  heart: (frames) => frames.filter((f) => f.length >= 18)
    .flatMap((f) => tenMinutes(f, 1, 6, 1, (i) => (f[i] > 40 && f[i] < 200 ? f[i] : null))),
  // Cada resposta traz os passos de uma hora.
  steps: (frames) => frames.filter((f) => f.length >= 8 && f[1] !== 0xfd && dateOk(f, 1))
    .map((f) => ({ at: at(f, 1, f[5] * 60), value: u16(f, 6) })),
  oxygen: (frames) => frames.filter((f) => f[1] === 0xfa && f.length >= 9)
    .flatMap((f) => tenMinutes(f, 2, 8, 1, (i) => (f[i] > 0 && f[i] <= 100 ? f[i] : null))),
  // Trios de humor, estresse e cansaço; aqui só interessa o estresse.
  stress: (frames) => frames.filter((f) => f[1] === 0xfa && f.length >= 11)
    .flatMap((f) => tenMinutes(f, 2, 9, 3, (i) => (f[i] > 0 && f[i] <= 100 ? f[i] : null))),
  sleep(frames) {
    const nights = [];
    for (const f of frames) {
      if (f[0] === 0x31 && f[1] === 1 && dateOk(f, 2)) nights.push({ head: f, data: [] });
      else if (f[0] === 0x32) nights.at(-1)?.data.push(...f.slice(1));
    }
    return nights.flatMap(({ head, data }) => {
      // Registros de seis bytes: hora, minuto, fase + 1, livre, duração em minutos. A data é a da manhã.
      const out = [];
      const day = dayKey(at(head, 2, 0));
      let shift = null, before = -1;
      for (let i = 0; i + 6 <= data.length; i += 6) {
        const stage = Math.max(0, data[i + 2] - 1), minutes = u16(data, i + 4);
        if (data[i] > 23 || data[i + 1] > 59 || !minutes || minutes > 1440 || stage > 3) continue;
        const t = data[i] * 60 + data[i + 1];
        if (shift === null) shift = t >= 18 * 60 ? -1440 : 0;
        else if (t < before) shift = 0;
        before = t;
        out.push({ at: at(head, 2, t + shift), stage: STAGES[stage], minutes, day });
      }
      return out;
    });
  },
};
export const decode = (kind, frames) => decoders[kind](frames);

export function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Resume tudo por dia, do mais recente para o mais antigo. */
export function byDay(history) {
  const days = {};
  const get = (key) => (days[key] ??= { day: key, steps: null, heart: [], oxygen: [], stress: [], sleep: null });
  for (const r of history.steps ?? []) { const d = get(dayKey(r.at)); d.steps = (d.steps ?? 0) + r.value; }
  for (const kind of ['heart', 'oxygen', 'stress']) for (const r of history[kind] ?? []) get(dayKey(r.at))[kind].push(r.value);
  for (const r of history.sleep ?? []) { const d = get(r.day); d.sleep = (d.sleep ?? 0) + (r.stage === 'awake' ? 0 : r.minutes); }
  const stats = (v) => (v.length ? { min: Math.min(...v), max: Math.max(...v), avg: Math.round(v.reduce((a, b) => a + b) / v.length) } : null);
  return Object.values(days).sort((a, b) => b.day.localeCompare(a.day))
    .map((d) => ({ ...d, heart: stats(d.heart), oxygen: stats(d.oxygen), stress: stats(d.stress) }));
}
