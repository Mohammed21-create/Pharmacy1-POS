const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    user: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      name: { type: String, required: true },
    },
    action: {
      type: String,
      required: true,
      enum: [
        'PRODUCT_ADDED',
        'PRODUCT_UPDATED',
        'PRODUCT_DELETED',
        'PRODUCT_RESTOCKED',
        'PRICE_CHANGED',
        'SALE_COMPLETED',
        'CASHIER_LOGIN',
        'CASHIER_LOGOUT',
        'CASHIER_CREATED',
        'CASHIER_UPDATED',
        'CASHIER_DISABLED',
        'CASHIER_ENABLED',
        'CASHIER_PASSWORD_RESET',
        'BRANCH_CREATED',
        'BRANCH_UPDATED',
        'BRANCH_STATUS_CHANGED',
        'SETTINGS_UPDATED',
      ],
    },
    description: { type: String, required: true },
  },
  { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
