const Counter = require('../models/Counter');

/**
 * Atomically generates the next internal barcode, formatted as AUTO00000001.
 * The "AUTO" prefix makes it obvious at a glance that this code was generated
 * by the system rather than printed by the manufacturer, so admins can tell
 * the two apart when a product already has a real barcode to type in instead.
 * Rendered as a Code128 barcode label (see the "View barcode" button in the
 * admin Products page) so it can still be printed and scanned like any other.
 */
async function nextAutoBarcode() {
  const counter = await Counter.findOneAndUpdate(
    { _id: 'productBarcode' },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `AUTO${String(counter.seq).padStart(8, '0')}`;
}

module.exports = { nextAutoBarcode };
