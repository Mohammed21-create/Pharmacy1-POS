/* global navigator, toast, formatMoney */

/**
 * Talks to common ESC/POS Bluetooth LE thermal receipt printers (58mm/80mm).
 *
 * IMPORTANT LIMITS (shown to the cashier, never hidden):
 * - Web Bluetooth is only available in Chromium-based browsers on Android
 *   and desktop. It is NOT available in Safari/iOS or Firefox.
 * - Not every Bluetooth thermal printer exposes a GATT service Chrome can
 *   use, and printer firmware varies a lot between cheap models.
 * - When Bluetooth printing isn't available or fails, the app always falls
 *   back to the browser's normal print dialog so a receipt can still be
 *   produced (e.g. printed to a paired/shared printer or saved as PDF).
 */
const BtPrinter = (() => {
  // Common write-characteristic UUIDs used by many inexpensive ESC/POS BLE
  // thermal printers. Not exhaustive - firmware varies by manufacturer.
  const KNOWN_SERVICE_UUIDS = [
    '000018f0-0000-1000-8000-00805f9b34fb',
    '0000ff00-0000-1000-8000-00805f9b34fb',
    '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  ];

  let device = null;
  let characteristic = null;

  function isSupported() {
    return typeof navigator !== 'undefined' && !!navigator.bluetooth;
  }

  function isConnected() {
    return !!(device && device.gatt && device.gatt.connected && characteristic);
  }

  /** Opens the browser's Bluetooth device picker and locates a writable characteristic. */
  async function connect() {
    if (!isSupported()) {
      throw new Error('Bluetooth printing is not supported in this browser.');
    }

    device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: KNOWN_SERVICE_UUIDS,
    });

    device.addEventListener('gattserverdisconnected', () => {
      characteristic = null;
      toast(`${device.name || 'Printer'} disconnected`, 'default');
    });

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();

    for (const service of services) {
      const chars = await service.getCharacteristics().catch(() => []);
      const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
      if (writable) {
        characteristic = writable;
        break;
      }
    }

    if (!characteristic) {
      throw new Error('Connected, but no printable service was found on this device.');
    }

    return device.name || 'Printer';
  }

  /** Reconnects to the last device used in this session, if the browser still allows it. */
  async function reconnect() {
    if (!device) throw new Error('No previously connected printer in this session.');
    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();
    for (const service of services) {
      const chars = await service.getCharacteristics().catch(() => []);
      const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
      if (writable) {
        characteristic = writable;
        return device.name || 'Printer';
      }
    }
    throw new Error('Could not find a printable service on reconnect.');
  }

  function disconnect() {
    if (device && device.gatt && device.gatt.connected) device.gatt.disconnect();
    characteristic = null;
  }

  /** BLE writes are limited in size, so data is sent in small chunks with a short pause. */
  async function writeBytes(bytes) {
    if (!isConnected()) throw new Error('No printer connected.');
    const chunkSize = 180;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.slice(i, i + chunkSize);
      if (characteristic.properties.writeWithoutResponse) {
        await characteristic.writeValueWithoutResponse(chunk);
      } else {
        await characteristic.writeValue(chunk);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  // ---- ESC/POS command builders ----
  const ESC = 0x1b;
  const GS = 0x1d;

  function textToBytes(str) {
    return Array.from(new TextEncoder().encode(str));
  }

  function padLine(left, right, width) {
    const space = Math.max(1, width - left.length - right.length);
    return left + ' '.repeat(space) + right;
  }

  function buildReceiptBytes({ pharmacyName, sale, currencySymbol }) {
    const bytes = [];
    const push = (...b) => bytes.push(...b);
    const line = (str = '') => push(...textToBytes(str + '\n'));

    push(ESC, 0x40); // initialize
    push(ESC, 0x61, 0x01); // center align

    push(ESC, 0x21, 0x18); // double height+width for the pharmacy name
    line(pharmacyName || 'Pharmacy');
    push(ESC, 0x21, 0x00); // back to normal text

    line('Receipt ' + sale.receiptNumber);
    line(new Date(sale.createdAt).toLocaleString());
    line('Cashier: ' + sale.cashier.name);
    push(ESC, 0x61, 0x00); // left align
    line('--------------------------------');

    for (const item of sale.items) {
      const left = `${item.name} x${item.quantity}`;
      const right = formatMoney(item.price * item.quantity, currencySymbol);
      line(padLine(left, right, 32));
    }

    line('--------------------------------');
    push(ESC, 0x21, 0x08); // bold
    line(padLine('TOTAL', formatMoney(sale.totalAmount, currencySymbol), 32));
    push(ESC, 0x21, 0x00);
    line(padLine('PAID', formatMoney(sale.amountPaid, currencySymbol), 32));
    line(padLine('CHANGE', formatMoney(sale.change, currencySymbol), 32));
    line('--------------------------------');
    push(ESC, 0x61, 0x01);
    line('Thank you!');
    line('');
    line('');

    push(GS, 0x56, 0x42, 0x00); // partial cut (ignored harmlessly by printers without a cutter)
    return new Uint8Array(bytes);
  }

  async function printReceipt(sale, config) {
    if (isConnected()) {
      const bytes = buildReceiptBytes({
        pharmacyName: config.pharmacyName,
        sale,
        currencySymbol: config.currencySymbol,
      });
      await writeBytes(bytes);
      return 'bluetooth';
    }
    // Fallback: normal browser print of the on-screen receipt markup.
    window.print();
    return 'browser';
  }

  async function testPrint() {
    const bytes = new Uint8Array([
      ESC, 0x40,
      ...textToBytes('Printer test OK\n'),
      ...textToBytes(new Date().toLocaleString() + '\n\n\n'),
      GS, 0x56, 0x42, 0x00,
    ]);
    await writeBytes(bytes);
  }

  return { isSupported, isConnected, connect, reconnect, disconnect, printReceipt, testPrint };
})();
