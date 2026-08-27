const mongoose = require('mongoose');
const Product = require('../models/Product');
const Sale = require('../models/Sale');

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

// GET /api/dashboard/summary?branch=  (admin only; omit branch to combine every branch)
async function summary(req, res, next) {
  try {
    const { branch } = req.query;
    const productQuery = { active: true };
    if (branch) productQuery.branch = branch;

    // Not using .lean() here: stockStatus/expiryStatus are virtual getters
    // that only exist on hydrated documents.
    const products = await Product.find(productQuery);

    const totalProducts = products.length;
    const totalStock = products.reduce((sum, p) => sum + p.quantity, 0);
    const lowStock = products.filter((p) => p.stockStatus === 'low_stock');
    const outOfStock = products.filter((p) => p.stockStatus === 'out_of_stock');
    const expired = products.filter((p) => p.expiryStatus === 'expired');
    const expiringSoon = products.filter((p) => p.expiryStatus === 'expiring_soon');

    // Value of everything currently on the shelf, at selling price - useful as
    // "money expected" if all remaining stock eventually sells.
    const moneyExpected = products.reduce((sum, p) => sum + p.sellingPrice * p.quantity, 0);

    const saleMatch = { createdAt: { $gte: startOfToday() } };
    if (branch) saleMatch.branch = new mongoose.Types.ObjectId(branch);

    const [todayAgg] = await Sale.aggregate([
      { $match: saleMatch },
      {
        $group: {
          _id: null,
          todaySales: { $sum: '$totalAmount' },
          todayProfit: { $sum: '$profit' },
          moneyReceived: { $sum: '$amountPaid' },
          transactions: { $sum: 1 },
        },
      },
    ]);

    res.json({
      totalProducts,
      totalStock,
      todaySales: todayAgg?.todaySales || 0,
      todayProfit: todayAgg?.todayProfit || 0,
      todayTransactions: todayAgg?.transactions || 0,
      moneyReceivedToday: todayAgg?.moneyReceived || 0,
      moneyExpected,
      lowStockCount: lowStock.length,
      outOfStockCount: outOfStock.length,
      expiredCount: expired.length,
      expiringSoonCount: expiringSoon.length,
      lowStockProducts: lowStock,
      outOfStockProducts: outOfStock,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { summary };
