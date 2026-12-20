// เชื่อมต่อ ELM327 แบบ BLE ผ่าน Web Bluetooth (Bluefy บน iOS, Chrome บน Windows/Android)

const uuid16 = (short) => `0000${short}-0000-1000-8000-00805f9b34fb`;

// ELM327 แต่ละยี่ห้อใช้ UUID ไม่เหมือนกัน เรียงจากที่พบบ่อย: [service, notify, write]
const KNOWN = [
  [uuid16('fff0'), uuid16('fff1'), uuid16('fff2')],
  [uuid16('ffe0'), uuid16('ffe1'), uuid16('ffe1')],
  [uuid16('18f0'), uuid16('2af0'), uuid16('2af1')],
  ['e7810a71-73ae-499d-8c15-faa9aef0c3f2', 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'],
  ['49535343-fe7d-4ae5-8fa9-9fafd205e455', '49535343-1e4d-4bd9-ba61-23c647249616', '49535343-8841-43f4-a8d4-ecbe34729bb3'],
  ['6e400001-b5a3-f393-e0a9-e50e24dcca9e', '6e400003-b5a3-f393-e0a9-e50e24dcca9e', '6e400002-b5a3-f393-e0a9-e50e24dcca9e'],
];

export const isSupported = () => Boolean(globalThis.navigator?.bluetooth);

const canNotify = (c) => c.properties.notify || c.properties.indicate;
const canWrite = (c) => c.properties.write || c.properties.writeWithoutResponse;

export class BleTransport {
  constructor(log = () => {}) {
    this.log = log;
    this.onData = () => {};
    this.onClose = () => {};
    this.attempt = 0;
    this.handleNotify = (event) => {
      this.onData(new TextDecoder('latin1').decode(event.target.value));
    };
  }

  /** ต้องเรียกจากการแตะปุ่มโดยตรง เบราว์เซอร์จึงจะเปิดหน้าต่างเลือกอุปกรณ์ */
  async choose() {
    this.device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: KNOWN.map(([service]) => service),
    });
    this.name = this.device.name || 'ไม่มีชื่อ';
    this.device.addEventListener('gattserverdisconnected', () => {
      if (!this.device.gatt.connected) this.onClose();
    });
  }

  async connect() {
    this.log('info', `กำลังต่อ ${this.name}`);
    const attempt = ++this.attempt;
    const server = await this.device.gatt.connect();
    if (attempt !== this.attempt) throw new Error('ยกเลิกการต่อครั้งนี้แล้ว');
    const pairs = [];
    for (const [serviceId, notifyId, writeId] of KNOWN) {
      let chars;
      try {
        const service = await server.getPrimaryService(serviceId);
        chars = await service.getCharacteristics();
      } catch {
        continue; // อุปกรณ์นี้ไม่มี service นี้
      }
      for (const c of chars) {
        const flags = Object.entries({ notify: canNotify(c), write: canWrite(c) })
          .filter(([, on]) => on).map(([name]) => name).join('+');
        this.log('info', `พบ ${serviceId.slice(0, 8)} / ${c.uuid.slice(0, 8)} ${flags}`);
      }
      const known = {
        notify: chars.find((c) => c.uuid === notifyId && canNotify(c)),
        write: chars.find((c) => c.uuid === writeId && canWrite(c)),
      };
      if (known.notify && known.write) pairs.push(known);
      // เผื่ออะแดปเตอร์ที่สลับหน้าที่ของ characteristic
      for (const notify of chars.filter(canNotify)) {
        for (const write of chars.filter(canWrite)) {
          if (notify !== known.notify || write !== known.write) pairs.push({ notify, write });
        }
      }
    }
    if (!pairs.length) throw new Error('อุปกรณ์นี้ไม่มีช่องสื่อสารแบบ ELM327 ที่รู้จัก');

    for (const pair of pairs) {
      if (await this.#probe(pair)) return;
    }
    throw new Error('ต่อ BLE ได้ แต่อะแดปเตอร์ไม่ตอบคำสั่ง ELM327');
  }

  /** ลองส่ง ATI ถ้าได้เครื่องหมาย > กลับมาแปลว่าเป็นช่องที่ถูก */
  async #probe({ notify, write }) {
    const original = this.onData;
    let timer;
    try {
      const answered = new Promise((resolve) => {
        let text = '';
        this.onData = (chunk) => {
          text += chunk;
          if (text.includes('>')) resolve(true);
        };
        timer = setTimeout(() => resolve(false), 2500);
      });
      notify.addEventListener('characteristicvaluechanged', this.handleNotify);
      await notify.startNotifications();
      this.writer = write;
      await this.write('ATI\r');
      if (await answered) {
        this.log('info', `ใช้ช่อง ${notify.uuid.slice(0, 8)} / ${write.uuid.slice(0, 8)}`);
        return true;
      }
    } catch (error) {
      this.log('err', `ช่อง ${notify.uuid.slice(0, 8)}: ${error.message}`);
    } finally {
      clearTimeout(timer);
      this.onData = original;
    }
    notify.removeEventListener('characteristicvaluechanged', this.handleNotify);
    await notify.stopNotifications().catch(() => {});
    return false;
  }

  async write(text) {
    const bytes = new TextEncoder().encode(text);
    const c = this.writer;
    for (let i = 0; i < bytes.length; i += 20) {
      const chunk = bytes.slice(i, i + 20);
      if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) {
        await c.writeValueWithoutResponse(chunk);
      } else if (c.writeValueWithResponse) {
        await c.writeValueWithResponse(chunk);
      } else {
        await c.writeValue(chunk);
      }
    }
  }

  /** หยุดการต่อที่ค้างอยู่ เพื่อเริ่มต่อใหม่จากสถานะสะอาด */
  cancel() {
    this.attempt++;
    try { this.device?.gatt.disconnect(); } catch { /* ไม่ได้ต่ออยู่แล้ว */ }
  }

  async disconnect() {
    this.cancel();
    this.onClose();
  }
}
