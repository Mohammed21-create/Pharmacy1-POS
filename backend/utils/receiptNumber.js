const Counter = require('../models/Counter');

/**
 * Atomically increments and returns the next receipt number, formatted as INV-00001.
 * Using findOneAndUpdate with $inc + upsert avoids race conditions between two
 * cashiers completing a sale at the same moment.
 */
async function nextReceiptNumber() {
  const counter = await Counter.findOneAndUpdate(
    { _id: 'receiptNumber' },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `INV-${String(counter.seq).padStart(5, '0')}`;
}

module.exports = { nextReceiptNumber };
