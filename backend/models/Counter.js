const mongoose = require('mongoose');

// A tiny collection holding one document per named sequence (e.g. "receiptNumber").
// findOneAndUpdate with $inc is atomic in MongoDB, so concurrent sales never collide.
const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

module.exports = mongoose.model('Counter', counterSchema);
