const mongoose = require('mongoose');

const saleItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true }, // snapshot, in case product is later renamed/deleted
    quantity: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 }, // selling price at time of sale
    cost: { type: Number, required: true, min: 0 }, // cost price at time of sale
  },
  { _id: false }
);

const saleSchema = new mongoose.Schema(
  {
    receiptNumber: { type: String, required: true, unique: true },
    branch: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', required: true },
    cashier: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      name: { type: String, required: true },
    },
    items: { type: [saleItemSchema], validate: (v) => Array.isArray(v) && v.length > 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    totalCost: { type: Number, required: true, min: 0 },
    profit: { type: Number, required: true },
    amountPaid: { type: Number, required: true, min: 0 },
    change: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: ['cash', 'mobile_money', 'card'], default: 'cash' },
  },
  { timestamps: true }
);

saleSchema.index({ createdAt: -1 });
saleSchema.index({ branch: 1, createdAt: -1 });

module.exports = mongoose.model('Sale', saleSchema);
