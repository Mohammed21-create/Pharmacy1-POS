const mongoose = require('mongoose');

const branchSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true, default: '' },
    active: { type: Boolean, default: true }, // disabled branches stay for history but can't sell
  },
  { timestamps: true }
);

module.exports = mongoose.model('Branch', branchSchema);
