const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    branch: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', required: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, trim: true, default: 'General' },
    barcode: {
      type: String,
      trim: true,
      unique: true,
      sparse: true, // allow multiple products without a barcode (auto-generated before save otherwise)
    },
    costPrice: { type: Number, required: true, min: 0 },
    sellingPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 0, default: 0 },
    minStock: { type: Number, required: true, min: 0, default: 5 },
    expiryDate: { type: Date },
    active: { type: Boolean, default: true }, // soft delete
  },
  { timestamps: true }
);

productSchema.index({ name: 'text', barcode: 'text' });
productSchema.index({ branch: 1, active: 1 });

productSchema.virtual('profitPerUnit').get(function () {
  return this.sellingPrice - this.costPrice;
});

productSchema.virtual('stockStatus').get(function () {
  if (this.quantity <= 0) return 'out_of_stock';
  if (this.quantity <= this.minStock) return 'low_stock';
  return 'ok';
});

productSchema.virtual('expiryStatus').get(function () {
  if (!this.expiryDate) return 'none';
  const now = new Date();
  const soonThreshold = new Date();
  soonThreshold.setDate(now.getDate() + 30); // expiring within 30 days counts as "soon"
  if (this.expiryDate < now) return 'expired';
  if (this.expiryDate <= soonThreshold) return 'expiring_soon';
  return 'ok';
});

productSchema.set('toJSON', { virtuals: true });
productSchema.set('toObject', { virtuals: true });

module.exports = mongoose.model('Product', productSchema);
