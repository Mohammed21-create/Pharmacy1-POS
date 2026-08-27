const mongoose = require('mongoose');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const { nextReceiptNumber } = require('../utils/receiptNumber');
const { logAction } = require('../utils/audit');

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
function startOfWeek() {
  const d = startOfToday();
  const day = d.getDay(); // 0 = Sunday
  d.setDate(d.getDate() - day);
  return d;
}
function startOfMonth() {
  const d = startOfToday();
  d.setDate(1);
  return d;
}

/**
 * POST /api/sales
 * Body: { items: [{ productId, quantity }], amountPaid, paymentMethod }
 *
 * The backend re-checks price and stock for every line item against the database
 * (never trusts totals sent by the client), decrements stock atomically per item,
 * and rolls back any decrements already applied if a later item fails.
 */
async function complete(req, res, next) {
  const { items, amountPaid, paymentMethod } = req.body;

  if (!req.user.branch) {
    return res.status(400).json({ message: 'Your account is not assigned to a branch. Ask an admin to fix this.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Cart is empty' });
  }
  if (amountPaid === undefined || Number(amountPaid) < 0) {
    return res.status(400).json({ message: 'A valid amount paid is required' });
  }

  const appliedDecrements = []; // for manual rollback if something fails partway through

  try {
    const saleItems = [];
    let totalAmount = 0;
    let totalCost = 0;

    for (const line of items) {
      const quantity = Number(line.quantity);
      if (!line.productId || !Number.isFinite(quantity) || quantity <= 0) {
        throw Object.assign(new Error('Each cart line needs a valid product and quantity'), { status: 400 });
      }

      // Scoped to the cashier's own branch - a cashier can never sell another branch's stock.
      const product = await Product.findOne({ _id: line.productId, active: true, branch: req.user.branch });
      if (!product) {
        throw Object.assign(new Error('A product in the cart no longer exists at your branch'), { status: 400 });
      }
      if (product.expiryDate && product.expiryDate < new Date()) {
        throw Object.assign(new Error(`${product.name} is expired and cannot be sold`), { status: 400 });
      }

      // Atomic, conditional decrement: only succeeds if enough stock remains right now.
      const updated = await Product.findOneAndUpdate(
        { _id: product._id, quantity: { $gte: quantity } },
        { $inc: { quantity: -quantity } },
        { new: true }
      );
      if (!updated) {
        throw Object.assign(
          new Error(`Not enough stock for ${product.name} (available: ${product.quantity})`),
          { status: 400 }
        );
      }
      appliedDecrements.push({ productId: product._id, quantity });

      // Prices are taken from the database record, never from the client payload.
      saleItems.push({
        product: product._id,
        name: product.name,
        quantity,
        price: product.sellingPrice,
        cost: product.costPrice,
      });
      totalAmount += product.sellingPrice * quantity;
      totalCost += product.costPrice * quantity;
    }

    if (Number(amountPaid) < totalAmount) {
      throw Object.assign(new Error('Amount paid is less than the total'), { status: 400 });
    }

    const receiptNumber = await nextReceiptNumber();
    const sale = await Sale.create({
      receiptNumber,
      branch: req.user.branch,
      cashier: { id: req.user._id, name: req.user.name },
      items: saleItems,
      totalAmount,
      totalCost,
      profit: totalAmount - totalCost,
      amountPaid: Number(amountPaid),
      change: Number(amountPaid) - totalAmount,
      paymentMethod: paymentMethod || 'cash',
    });

    await logAction({
      user: req.user,
      action: 'SALE_COMPLETED',
      description: `Sale ${receiptNumber} for ${totalAmount} by ${req.user.name}`,
    });

    const io = req.app.get('io');
    io.to('admins').emit('sale:created', sale);
    for (const dec of appliedDecrements) {
      const fresh = await Product.findById(dec.productId);
      if (fresh) {
        const cashierSafe = fresh.toJSON();
        delete cashierSafe.costPrice;
        delete cashierSafe.profitPerUnit;
        io.to('admins').emit('product:updated', fresh);
        io.to(`branch:${req.user.branch}`).emit('product:updated', cashierSafe);
        if (fresh.stockStatus === 'low_stock' || fresh.stockStatus === 'out_of_stock') {
          io.to('admins').emit('stock:alert', fresh);
        }
      }
    }

    res.status(201).json({ sale });
  } catch (err) {
    // Compensate: put back any stock we already deducted before the failure.
    for (const dec of appliedDecrements) {
      await Product.updateOne({ _id: dec.productId }, { $inc: { quantity: dec.quantity } }).catch(() => {});
    }
    next(err);
  }
}

function rangeFromFilter(filter) {
  if (filter === 'week') return startOfWeek();
  if (filter === 'month') return startOfMonth();
  return startOfToday();
}

// GET /api/sales?range=today|week|month&cashierId=&branch=
async function list(req, res, next) {
  try {
    const { range, limit } = req.query;
    let { cashierId, branch } = req.query;
    // Cashiers may only ever see their own branch and their own sales, regardless of the query string.
    if (req.user.role === 'cashier') {
      cashierId = req.user._id.toString();
      branch = String(req.user.branch);
    }

    const query = {};
    if (range) query.createdAt = { $gte: rangeFromFilter(range) };
    if (cashierId) query['cashier.id'] = cashierId;
    if (branch) query.branch = branch;

    const sales = await Sale.find(query)
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(limit) || 50, 200))
      .lean();

    res.json({ sales });
  } catch (err) {
    next(err);
  }
}

// GET /api/sales/summary?range=today|week|month&branch=
async function summary(req, res, next) {
  try {
    const { range } = req.query;
    let { cashierId, branch } = req.query;
    if (req.user.role === 'cashier') {
      cashierId = req.user._id.toString();
      branch = String(req.user.branch);
    }

    const match = { createdAt: { $gte: rangeFromFilter(range) } };
    if (cashierId) match['cashier.id'] = new mongoose.Types.ObjectId(cashierId);
    if (branch) match.branch = new mongoose.Types.ObjectId(branch);

    const [agg] = await Sale.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalSales: { $sum: '$totalAmount' },
          totalProfit: { $sum: '$profit' },
          totalMoneyReceived: { $sum: '$amountPaid' },
          itemsSold: { $sum: { $sum: '$items.quantity' } },
          transactions: { $sum: 1 },
        },
      },
    ]);

    res.json({
      summary: agg || {
        totalSales: 0,
        totalProfit: 0,
        totalMoneyReceived: 0,
        itemsSold: 0,
        transactions: 0,
      },
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/sales/:id  (single receipt, e.g. for reprinting)
async function getOne(req, res, next) {
  try {
    const sale = await Sale.findById(req.params.id).lean();
    if (!sale) return res.status(404).json({ message: 'Sale not found' });
    if (req.user.role === 'cashier' && sale.cashier.id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'You can only view your own sales' });
    }
    res.json({ sale });
  } catch (err) {
    next(err);
  }
}

module.exports = { complete, list, summary, getOne };
