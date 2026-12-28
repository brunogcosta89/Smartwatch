// Comunicação com o QCY Watch GT por Web Bluetooth.
// Pareia e lê dados. Não acerta a hora nem muda configurações.
import { REQUESTS, decode, startsWith } from './history.js?v=3';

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
    case 0x26: // dados do mostrador: largura e altura em pixels
      return f[1] === 1 && f.length >= 15 ? { type: 'face', value: { width: f[6] << 8 | f[7], height: f[8] << 8 | f[9] } } : null;
    default:
      return null;
  }
}

/** A lista de recursos diz se o relógio só responde depois de pareado. */
export const needsBind = (v) => v.length >= 15 && (v[v.length - 13] & 4) !== 0;

export class Watch extends EventTarget {
  #main; #device; needsBind = false; #collect = null; #queue = Promise.resolve();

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
      this.#main = null;
      this.#log('desconectado');
      this.#emit('disconnected');
    }, { once: true });

    try {
      const server = await device.gatt.connect();
      this.#log('conectado');
      this.#main = await this.#open(server, MAIN);
      try {
        await this.#open(server, EXTRA);
      } catch (e) {
        this.#log(`canal extra indisponível: ${e.message}`);
      }
    } catch (e) {
      this.disconnect();
      throw e;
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
    } catch (e) {
      this.#log(`recursos ${ids.service.slice(4, 8)}: não lidos (${e.message})`);
    }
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
  #send(...bytes) {
    const job = this.#queue.then(async () => {
      if (!this.#main) throw new Error('O relógio não está conectado');
      this.#log(`> ${toHex(bytes)}`);
      const data = new Uint8Array(bytes);
      const c = this.#main;
      if (c.properties?.write === false && c.writeValueWithoutResponse) await c.writeValueWithoutResponse(data);
      else if (c.writeValueWithResponse) await c.writeValueWithResponse(data);
      else await c.writeValue(data);
    });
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
  startHeart() { return this.#send(0xe5, 0x11); }
  stopHeart() { return this.#send(0xe5, 0x00); }
  disconnect() { if (this.#device?.gatt.connected) this.#device.gatt.disconnect(); }
}
