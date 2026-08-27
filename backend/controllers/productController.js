const Product = require('../models/Product');
const { logAction } = require('../utils/audit');
const { nextAutoBarcode } = require('../utils/barcodeGenerator');

// Cashiers can browse and sell products but should not see cost price or
// profit margin - that stays admin-only. Admins get the full record.
function forRole(product, role) {
  const obj = product.toJSON();
  if (role === 'cashier') {
    delete obj.costPrice;
    delete obj.profitPerUnit;
  }
  return obj;
}

// Cashiers are pinned to their own branch. Admins may optionally scope a
// request to one branch via ?branch=<id> / body.branch, or omit it to see
// every branch combined.
function resolveBranchScope(req) {
  if (req.user.role === 'cashier') return String(req.user.branch);
  return req.query.branch || req.body.branch || null;
}

function validateProductInput(body, { partial = false } = {}) {
  const errors = [];
  const fields = ['name', 'costPrice', 'sellingPrice', 'quantity', 'minStock'];

  if (!partial) {
    for (const f of fields) {
      if (body[f] === undefined || body[f] === null || body[f] === '') {
        errors.push(`${f} is required`);
      }
    }
  }
  if (body.costPrice !== undefined && Number(body.costPrice) < 0) errors.push('costPrice cannot be negative');
  if (body.sellingPrice !== undefined && Number(body.sellingPrice) < 0) errors.push('sellingPrice cannot be negative');
  if (body.quantity !== undefined && Number(body.quantity) < 0) errors.push('quantity cannot be negative');
  if (body.minStock !== undefined && Number(body.minStock) < 0) errors.push('minStock cannot be negative');

  return errors;
}

// GET /api/products?search=&category=&status=low|out|expired|expiring_soon&branch=
async function list(req, res, next) {
  try {
    const { search, category, status } = req.query;
    const query = { active: true };

    const branch = resolveBranchScope(req);
    if (branch) query.branch = branch;
    if (category) query.category = category;
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { barcode: { $regex: search, $options: 'i' } },
      ];
    }

    // Not using .lean() here: the stockStatus/expiryStatus virtuals below are
    // getters on hydrated documents (lean() skips schema virtuals entirely).
    let products = await Product.find(query).sort({ name: 1 }).populate('branch', 'name');

    if (status === 'low') products = products.filter((p) => p.stockStatus === 'low_stock');
    if (status === 'out') products = products.filter((p) => p.stockStatus === 'out_of_stock');
    if (status === 'expired') products = products.filter((p) => p.expiryStatus === 'expired');
    if (status === 'expiring_soon') products = products.filter((p) => p.expiryStatus === 'expiring_soon');

    res.json({ products: products.map((p) => forRole(p, req.user.role)) });
  } catch (err) {
    next(err);
  }
}

// GET /api/products/:id
async function getOne(req, res, next) {
  try {
    const product = await Product.findOne({ _id: req.params.id, active: true }).populate('branch', 'name');
    if (!product) return res.status(404).json({ message: 'Product not found' });
    if (req.user.role === 'cashier' && String(product.branch._id) !== String(req.user.branch)) {
      return res.status(403).json({ message: 'That product belongs to a different branch' });
    }
    res.json({ product: forRole(product, req.user.role) });
  } catch (err) {
    next(err);
  }
}

// GET /api/products/barcode/:code  (used by the cashier barcode scan/search box)
async function getByBarcode(req, res, next) {
  try {
    const query = { barcode: req.params.code, active: true };
    if (req.user.role === 'cashier') query.branch = req.user.branch;

    const product = await Product.findOne(query).populate('branch', 'name');
    if (!product) return res.status(404).json({ message: 'No product with that barcode' });
    res.json({ product: forRole(product, req.user.role) });
  } catch (err) {
    next(err);
  }
}

// POST /api/products
async function create(req, res, next) {
  try {
    const errors = validateProductInput(req.body);
    if (errors.length) return res.status(400).json({ message: errors.join(', ') });

    const branch = req.body.branch;
    if (!branch) return res.status(400).json({ message: 'Please choose which branch this product belongs to' });

    // Admin left the barcode blank: generate one automatically so the product
    // can still be scanned once a label is printed for it (see "View barcode").
    const barcode = req.body.barcode ? req.body.barcode.trim() : await nextAutoBarcode();

    const product = await Product.create({
      branch,
      name: req.body.name,
      category: req.body.category || 'General',
      barcode,
      costPrice: req.body.costPrice,
      sellingPrice: req.body.sellingPrice,
      quantity: req.body.quantity,
      minStock: req.body.minStock,
      expiryDate: req.body.expiryDate || undefined,
    });
    await product.populate('branch', 'name');

    await logAction({
      user: req.user,
      action: 'PRODUCT_ADDED',
      description: `Added product "${product.name}" (stock: ${product.quantity})`,
    });

    const io = req.app.get('io');
    io.to('admins').emit('product:created', product);
    io.to(`branch:${branch}`).emit('product:created', forRole(product, 'cashier'));

    res.status(201).json({ product });
  } catch (err) {
    next(err);
  }
}

// PUT /api/products/:id
async function update(req, res, next) {
  try {
    const errors = validateProductInput(req.body, { partial: true });
    if (errors.length) return res.status(400).json({ message: errors.join(', ') });

    const product = await Product.findOne({ _id: req.params.id, active: true });
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const priceChanged =
      (req.body.costPrice !== undefined && Number(req.body.costPrice) !== product.costPrice) ||
      (req.body.sellingPrice !== undefined && Number(req.body.sellingPrice) !== product.sellingPrice);

    const editable = ['name', 'category', 'costPrice', 'sellingPrice', 'quantity', 'minStock', 'expiryDate', 'branch'];
    for (const field of editable) {
      if (req.body[field] !== undefined) product[field] = req.body[field] || undefined;
    }

    // Barcode is special: clearing it doesn't leave the product unscannable -
    // it gets a fresh auto-generated code instead.
    if (req.body.barcode !== undefined) {
      product.barcode = req.body.barcode.trim() || (await nextAutoBarcode());
    }

    await product.save();
    await product.populate('branch', 'name');

    await logAction({
      user: req.user,
      action: priceChanged ? 'PRICE_CHANGED' : 'PRODUCT_UPDATED',
      description: `Updated product "${product.name}"`,
    });

    const io = req.app.get('io');
    io.to('admins').emit('product:updated', product);
    io.to(`branch:${product.branch._id}`).emit('product:updated', forRole(product, 'cashier'));

    res.json({ product });
  } catch (err) {
    next(err);
  }
}

// POST /api/products/:id/restock  { amount }
async function restock(req, res, next) {
  try {
    const amount = Number(req.body.amount);
    if (!amount || amount <= 0) {
      return res.status(400).json({ message: 'Restock amount must be a positive number' });
    }

    const product = await Product.findOne({ _id: req.params.id, active: true }).populate('branch', 'name');
    if (!product) return res.status(404).json({ message: 'Product not found' });

    product.quantity += amount;
    await product.save();

    await logAction({
      user: req.user,
      action: 'PRODUCT_RESTOCKED',
      description: `Restocked "${product.name}" by ${amount} (new total: ${product.quantity})`,
    });

    const io = req.app.get('io');
    io.to('admins').emit('product:updated', product);
    io.to(`branch:${product.branch._id}`).emit('product:updated', forRole(product, 'cashier'));

    res.json({ product });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/products/:id  (soft delete so historical sales still reference it)
async function remove(req, res, next) {
  try {
    const product = await Product.findOne({ _id: req.params.id, active: true });
    if (!product) return res.status(404).json({ message: 'Product not found' });

    product.active = false;
    await product.save();

    await logAction({
      user: req.user,
      action: 'PRODUCT_DELETED',
      description: `Deleted product "${product.name}"`,
    });

    const io = req.app.get('io');
    io.to('admins').emit('product:deleted', { id: product._id });
    io.to(`branch:${product.branch}`).emit('product:deleted', { id: product._id });

    res.json({ message: 'Product deleted' });
  } catch (err) {
    next(err);
  }
}

module.exports = { list, getOne, getByBarcode, create, update, restock, remove };
