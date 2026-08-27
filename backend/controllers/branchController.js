const Branch = require('../models/Branch');
const Product = require('../models/Product');
const User = require('../models/User');
const { logAction } = require('../utils/audit');

// GET /api/branches
// Admins see every branch (active or not); cashiers only ever need their own,
// which the frontend already gets from their logged-in user record.
async function list(req, res, next) {
  try {
    const branches = await Branch.find().sort({ name: 1 });
    res.json({ branches });
  } catch (err) {
    next(err);
  }
}

// POST /api/branches  { name, address }
async function create(req, res, next) {
  try {
    const { name, address } = req.body;
    if (!name) return res.status(400).json({ message: 'Branch name is required' });

    const branch = await Branch.create({ name: name.trim(), address: (address || '').trim() });
    await logAction({ user: req.user, action: 'BRANCH_CREATED', description: `Created branch "${branch.name}"` });
    res.status(201).json({ branch });
  } catch (err) {
    next(err);
  }
}

// PUT /api/branches/:id  { name, address }
async function update(req, res, next) {
  try {
    const branch = await Branch.findById(req.params.id);
    if (!branch) return res.status(404).json({ message: 'Branch not found' });

    if (req.body.name) branch.name = req.body.name.trim();
    if (req.body.address !== undefined) branch.address = req.body.address.trim();
    await branch.save();

    await logAction({ user: req.user, action: 'BRANCH_UPDATED', description: `Updated branch "${branch.name}"` });
    res.json({ branch });
  } catch (err) {
    next(err);
  }
}

// PUT /api/branches/:id/status  { active }
async function setActive(req, res, next) {
  try {
    const branch = await Branch.findById(req.params.id);
    if (!branch) return res.status(404).json({ message: 'Branch not found' });

    branch.active = Boolean(req.body.active);
    await branch.save();

    await logAction({
      user: req.user,
      action: 'BRANCH_STATUS_CHANGED',
      description: `${branch.active ? 'Enabled' : 'Disabled'} branch "${branch.name}"`,
    });
    res.json({ branch });
  } catch (err) {
    next(err);
  }
}

// GET /api/branches/:id/counts  (used to warn before disabling a branch in use)
async function counts(req, res, next) {
  try {
    const [productCount, cashierCount] = await Promise.all([
      Product.countDocuments({ branch: req.params.id, active: true }),
      User.countDocuments({ branch: req.params.id, role: 'cashier', active: true }),
    ]);
    res.json({ productCount, cashierCount });
  } catch (err) {
    next(err);
  }
}

module.exports = { list, create, update, setActive, counts };
