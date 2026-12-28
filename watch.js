// Comunicação com o QCY Watch GT por Web Bluetooth.
// Pareia, lê dados, acerta a hora e envia mostradores.
import { REQUESTS, decode, startsWith } from './history.js?v=4';

const uuid = (s) => `0000${s}-0000-1000-8000-00805f9b34fb`;
const MAIN = { service: uuid('55ff'), write: uuid('33f1'), notify: uuid('33f2') };
const EXTRA = { service: uuid('56ff'), write: uuid('34f1'), notify: uuid('34f2') };

export const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Traduz uma resposta do relógio. Devolve null quando não é um dado que usamos. */
export function parse(f) {
  if (f.length < 2) return null;
  switch (f[0]) {
    case 0xa2:
      return f[1] <= 100 ? { type: 'battery', value: f[1] } : null;
    case 0xa1:
      return { type: 'version', value: String.fromCharCode(...f.slice(1)).replace(/[^\x20-\x7e]/g, '').trim() };
    case 0xe5:
      if (f[1] === 0xfd) return { type: 'heartFailed' };
      if (f[1] === 0 && f.length === 2) return { type: 'heartStopped' };
      if (f.length > 3 && f[3] >= 30 && f[3] < 250) return { type: 'heart', value: f[3] };
      return null;
    case 0x33: // pareamento: 1 e 2 aceito, 3 e 4 aguardando o toque no relógio, 5 recusado
      return f[1] === 4 && f.length > 2 ? { type: 'bind', value: f[2] } : null;
    case 0x26:
      // tela: tamanho, formato (2 = redonda), maior arquivo aceito, compressão e quantos espaços há para mostradores
      if (f[1] === 1 && f.length >= 15) return { type: 'face', value: { width: f[6] << 8 | f[7], height: f[8] << 8 | f[9], screen: f[10],
        room: (f[11] << 24 | f[12] << 16 | f[13] << 8 | f[14]) >>> 0, packed: f[15] >= 2, slots: f[16] || 1 } };
      if (f[1] === 2) return { type: 'faceReady' };
      if (f[1] === 3) return { type: 'faceStatus', value: { code: f[2], from: f[3] << 8 | f[4] } };
      if (f[1] === 5 && f.length >= 7) return { type: 'faceSlot', value: (f[3] << 24 | f[4] << 16 | f[5] << 8 | f[6]) >>> 0 };
      return f[1] === 6 ? { type: 'faceSlotSet' } : null;
    case 0x38: // áudio e chamadas: uma ligação Bluetooth separada, que o tocador do relógio usa
      if (f[1] === 2) return { type: 'audioSet' };
      return f[1] === 1 && f.length >= 30 ? { type: 'audio', value: { name: String.fromCharCode(...f.slice(2, 22)).replace(/[^\x20-\x7e]/g, '').trim(), on: f[28] === 1, paired: f[29] === 1 } } : null;
    default:
      return null;
  }
}

/** O Bluefy avisa falhas com texto puro em vez de Error. */
export const asError = (e) => (e instanceof Error ? e : Object.assign(new Error(e?.message || String(e)), { name: e?.name || 'Error' }));
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const tooBig = () => Object.assign(new Error('o mostrador ficou grande demais para o relógio'), { tooBig: true });

/** A lista de recursos diz se o relógio só responde depois de pareado. */
export const needsBind = (v) => v.length >= 15 && (v[v.length - 13] & 4) !== 0;

export class Watch extends EventTarget {
  #main; #extra; #max = 20; #device; needsBind = false; #collect = null; #queue = Promise.resolve();

  #emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  #log(text) { this.#emit('log', text); }

  /** showAll lista qualquer aparelho, para o caso de o relógio anunciar outro nome. */
  async connect(showAll = false) {
    const optionalServices = [MAIN.service, EXTRA.service];
    this.needsBind = false;
    this.#device = await navigator.bluetooth.requestDevice(showAll
      ? { acceptAllDevices: true, optionalServices }
      : { filters: [{ namePrefix: 'QCY' }], optionalServices });
    const device = this.#device;
    this.#log(`escolhido: ${device.name || 'sem nome'}`);
    device.addEventListener('gattserverdisconnected', () => {
      this.#main = this.#extra = null;
      this.#log('desconectado');
      this.#emit('disconnected');
    }, { once: true });

    try {
      const server = await device.gatt.connect();
      this.#log('conectado');
      this.#main = await this.#open(server, MAIN);
      try {
        this.#extra = await this.#open(server, EXTRA);
      } catch (e) {
        this.#log(`canal extra indisponível: ${asError(e).message}`);
      }
    } catch (e) {
      this.disconnect();
      throw asError(e);
    }
  }

  async #open(server, ids) {
    const service = await server.getPrimaryService(ids.service);
    const notify = await service.getCharacteristic(ids.notify);
    notify.addEventListener('characteristicvaluechanged', (e) => this.#heard(e.target.value));
    await notify.startNotifications();
    const write = await service.getCharacteristic(ids.write);
    try {
      const v = this.#bytes(await write.readValue());
      this.#log(`recursos ${ids.service.slice(4, 8)}: ${toHex(v)}`);
      if (ids === MAIN) this.needsBind = needsBind(v);
      else if (v.length > 1) { const max = v[0] << 8 | v[1]; if (max >= 20 && max <= 512) this.#max = max; }
    } catch (e) {
      this.#log(`recursos ${ids.service.slice(4, 8)}: não lidos (${asError(e).message})`);
    }
    const can = write.properties;
    this.#log(`escrita ${ids.write.slice(4, 8)}: com resposta ${can?.write ?? '?'}, sem resposta ${can?.writeWithoutResponse ?? '?'}`);
    return write;
  }

  #bytes(view) { return new Uint8Array(view.buffer, view.byteOffset, view.byteLength); }

  #heard(view) {
    const f = this.#bytes(view).slice();
    if (this.#collect?.(f)) return;
    this.#log(`< ${toHex(f)}`);
    const event = parse(f);
    if (event) this.#emit(event.type, event.value);
  }

  // Um envio por vez: o Bluetooth recusa operações simultâneas.
  #send(...bytes) { return this.#write(new Uint8Array(bytes)); }
  #write(data, extra = false, quick = false) {
    const job = this.#queue.then(async () => {
      const c = extra ? this.#extra : this.#main;
      if (!c) throw new Error('O relógio não está conectado');
      if (!extra) this.#log(`> ${toHex(data)}`);
      if (extra ? quick : c.properties?.write === false && c.writeValueWithoutResponse) await c.writeValueWithoutResponse(data);
      else if (c.writeValueWithResponse) await c.writeValueWithResponse(data);
      else await c.writeValue(data);
    }).catch((e) => { throw asError(e); });
    this.#queue = job.catch(() => {});
    return job;
  }

  /** Envia o pedido e espera a resposta desse tipo. */
  #ask(type, ...bytes) {
    return new Promise((resolve, reject) => {
      const done = (fn, v) => { clearTimeout(timer); this.removeEventListener(type, on); fn(v); };
      const on = (e) => done(resolve, e.detail);
      const timer = setTimeout(() => done(reject, new Error('o relógio não respondeu')), 5000);
      this.addEventListener(type, on);
      this.#send(...bytes).catch((e) => done(reject, e));
    });
  }

  /**
   * Apresenta este navegador ao relógio. id: número de 32 bits, sempre o mesmo.
   * onAsk é chamado quando o relógio pede confirmação na tela.
   */
  bind(id, onAsk) {
    return new Promise((resolve, reject) => {
      const done = (fn, v) => {
        clearTimeout(timer);
        this.removeEventListener('bind', on);
        this.removeEventListener('disconnected', lost);
        fn(v);
      };
      const on = (e) => {
        if (e.detail === 1 || e.detail === 2) done(resolve);
        else if (e.detail === 5) done(reject, new Error('o pareamento foi recusado no relógio'));
        else if (e.detail === 3 || e.detail === 4) {
          clearTimeout(timer);
          timer = setTimeout(() => done(reject, new Error('ninguém confirmou no relógio')), 60000);
          onAsk();
        }
      };
      const lost = () => done(reject, new Error('o relógio desconectou antes de parear'));
      let timer = setTimeout(() => done(reject, new Error('o relógio não respondeu ao pareamento')), 10000);
      this.addEventListener('bind', on);
      this.addEventListener('disconnected', lost);
      this.#send(0x33, 0x02, id >>> 24, id >>> 16 & 255, id >>> 8 & 255, id & 255).catch((e) => done(reject, e));
    });
  }

  battery() { return this.#ask('battery', 0xa2); }
  version() { return this.#ask('version', 0xa1); }
  face() { return this.#ask('face', 0x26, 0x01); }
  /**
   * Lê um tipo de histórico: heart, steps, sleep, oxygen ou stress.
   * Um por vez. O registro técnico guarda só a contagem, porque são dados de saúde.
   */
  history(kind) {
    const { send, codes, end } = REQUESTS[kind];
    return new Promise((resolve, reject) => {
      const frames = [];
      let timer;
      const done = (error) => {
        clearTimeout(timer);
        this.#collect = null;
        this.removeEventListener('disconnected', lost);
        if (error) return reject(error);
        const records = decode(kind, frames);
        this.#log(`${kind}: ${frames.length} respostas, ${records.length} registros`);
        resolve(records);
      };
      const lost = () => done(new Error('o relógio desconectou'));
      const wait = () => {
        clearTimeout(timer);
        timer = setTimeout(() => done(new Error(frames.length ? 'o histórico veio incompleto' : 'o relógio não respondeu')), 8000);
      };
      this.#collect = (f) => {
        if (!codes.includes(f[0])) return false;
        // F7 03 é o batimento do momento, que pode chegar no meio do histórico.
        if (kind === 'heart' && f[1] === 0x03) return true;
        if (startsWith(f, end)) done();
        else { frames.push(f); wait(); }
        return true;
      };
      this.addEventListener('disconnected', lost);
      wait();
      this.#send(...send).catch(done);
    });
  }
  /** Acerta a hora do relógio pela do celular. */
  setTime(d = new Date()) {
    const y = d.getFullYear();
    return this.#send(0xa3, y >> 8, y & 255, d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  }

  /** Espera um aviso do relógio. Chamar antes de enviar, para não perder a resposta. */
  #wait(type, ms, ok = () => true) {
    let stop;
    const promise = new Promise((resolve, reject) => {
      const done = (fn, v) => { clearTimeout(timer); this.removeEventListener(type, on); this.removeEventListener('disconnected', lost); fn(v); };
      const on = (e) => { if (ok(e.detail)) done(resolve, e.detail); };
      const lost = () => done(reject, new Error('o relógio desconectou'));
      const timer = setTimeout(() => done(reject, new Error('o relógio parou de responder')), ms);
      stop = () => done(resolve);
      this.addEventListener(type, on); this.addEventListener('disconnected', lost);
    });
    promise.catch(() => {});
    return { promise, stop };
  }

  /** Onde gravar: espaço vazio, senão um mostrador nosso, senão o primeiro. */
  async #slot(count) {
    const swap = (n) => ((n & 255) << 24 | (n >> 8 & 255) << 16 | (n >> 16 & 255) << 8 | n >>> 24) >>> 0;
    const ours = (n) => n >= 80000000 && n < 90000000;
    let mine = -1;
    for (let i = 0; i < count; i++) {
      let id;
      try { id = await this.#ask('faceSlot', 0x26, 0x05, i); } catch { break; }
      if (id === 0xffffffff) return i;
      if (mine < 0 && (ours(id) || ours(swap(id)))) mine = i;
    }
    return Math.max(0, mine);
  }

  /** Envia um mostrador pronto (face.js). info é a resposta de face(). */
  async sendFace(file, info, onProgress) {
    if (!this.#extra) throw new Error('este relógio não abriu o canal de mostradores');
    if (info.room && file.length > info.room) throw tooBig();
    if (info.slots > 1) { const n = await this.#slot(Math.min(info.slots, 9)); await this.#ask('faceSlotSet', 0x26, 0x06, n); }
    // Pacote e modo de escrita aceitos dependem do celular, que não os informa (e o iPhone descarta em silêncio
    // o que passa do limite): tenta do mais rápido ao mais lento até o relógio confirmar o primeiro bloco.
    const c = this.#extra, modes = [c.writeValueWithoutResponse && c.properties?.writeWithoutResponse !== false, false].filter((m, i) => m || i);
    const ways = [...new Set([244, 182, 20].map((n) => Math.min(n, this.#max)))].flatMap((size) => modes.map((quick) => [size, !!quick]));
    for (const [i, [size, quick]] of ways.entries()) {
      try { return await this.#pieces(file, size - 3, quick, onProgress); }
      catch (e) {
        this.#log(`pacote de ${size} ${quick ? 'sem' : 'com'} resposta: ${e.message}`);
        if (!e.refused || i === ways.length - 1 || !this.#extra) throw e;
      }
    }
  }
  async #pieces(file, size, quick, onProgress) {
    const ready = this.#wait('faceReady', 10000);
    await this.#send(0x26, 0x02); await ready.promise;
    this.#log(`enviando mostrador: ${file.length} bytes em pacotes de ${size + 3}`);
    const count = Math.ceil(file.length / size);
    let next = 0, retries = 0, answered = false;
    const status = (s) => {
      if (s?.code === 1) throw new Error('o relógio recebeu com erro. Tente de novo com o celular mais perto');
      if (s?.code === 2) throw tooBig();
      if (s?.code !== 3) return false;
      if (++retries > 12) throw new Error('o sinal está fraco. Aproxime o celular do relógio');
      next = s.from; return true;
    };
    let heard = null;
    const listen = (e) => { answered = true; if (e.detail.code >= 1 && e.detail.code <= 3) heard = e.detail; };
    this.addEventListener('faceStatus', listen);
    try {
      for (;;) {
        while (next < count) {
          const n = next++, from = n * size, piece = new Uint8Array(3 + Math.min(size, file.length - from));
          piece.set([0x27, n >> 8, n & 255]); piece.set(file.subarray(from, from + size), 3);
          // A cada 4096 bytes o relógio grava e avisa que pode continuar.
          const stop = next < count && (next * size >> 12) !== (n * size >> 12) ? this.#wait('faceStatus', 10000) : null;
          try { await this.#write(piece, true, quick); if (quick) await pause(4); }   // sem resposta, a folga evita encher a fila do celular
          catch (e) { stop?.stop(); throw e; }
          if (stop) await stop.promise;
          if (heard) { const s = heard; heard = null; if (status(s)) continue; }
          onProgress(Math.floor(next / count * 100));
        }
        const end = this.#wait('faceStatus', 30000);
        await this.#send(0x26, 0x03, 0x00);
        const s = await end.promise; heard = null;
        if (!status(s)) return;
      }
    } catch (e) { if (!answered) e.refused = true; throw e; }
    finally { this.removeEventListener('faceStatus', listen); }
  }

  /** Pedido pelo canal extra, esperando a resposta desse tipo. */
  async #askExtra(type, ...bytes) {
    const c = this.#extra;
    if (!c) throw new Error('este relógio não abriu o canal de áudio');
    const data = Uint8Array.from(bytes), reply = this.#wait(type, 8000), quick = !!c.writeValueWithoutResponse && c.properties?.writeWithoutResponse !== false;
    this.#log(`> ${toHex(data)}`);
    try { await this.#write(data, true, quick).catch((e) => { if (!quick) throw e; return this.#write(data, true); }); }
    catch (e) { reply.stop(); throw e; }
    return reply.promise;
  }
  /** Estado da ligação de áudio: {name, on, paired}. */
  audio() { return this.#askExtra('audio', 0x38, 1, 2, 0, ...crypto.getRandomValues(new Uint8Array(4))); }
  audioOn() { return this.#askExtra('audioSet', 0x38, 2, 1); }

  /** Manda o que está tocando para a tela de música do relógio. how: jeitos ainda em teste (volume, tempo, canal principal). */
  async song(text, { volume = false, time = false, main = false } = {}) {
    if (!this.#extra) throw new Error('este relógio não abriu o canal de música');
    // Corta em 52 bytes sem partir uma letra acentuada.
    let name = new TextEncoder().encode(text), n = Math.min(name.length, 52);
    while (n < name.length && (name[n] & 0xc0) === 0x80) n--;
    name = name.subarray(0, n);
    const quick = !!this.#extra.writeValueWithoutResponse && this.#extra.properties?.writeWithoutResponse !== false;
    await this.#send(0xd1, 0x0c, 1);
    if (volume) { await pause(50); await this.#send(0xd1, 0x0e, 100); await pause(50); await this.#send(0xd1, 0x0d, 50); await pause(50); }
    for (const p of [[0x3a, 1, 1, 0xff, 50, ...(time ? [0, 0, 0, 200, 0, 0, 0, 30] : Array(8).fill(0xff))], [0x3a, 6, n, ...name], [0x3a, 0xfa]]) {
      const data = Uint8Array.from(p);
      if (main) { await this.#write(data); await pause(90); continue; }
      this.#log(`> ${toHex(data)}`);
      await this.#write(data, true, quick).catch((e) => { if (!quick) throw e; return this.#write(data, true); });
      await pause(90);
    }
  }

  startHeart() { return this.#send(0xe5, 0x11); }
  stopHeart() { return this.#send(0xe5, 0x00); }
  disconnect() { if (this.#device?.gatt.connected) this.#device.gatt.disconnect(); }
}
