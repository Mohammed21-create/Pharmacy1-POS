const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Sale = require('../models/Sale');
const { logAction } = require('../utils/audit');

// GET /api/cashiers?branch=
async function list(req, res, next) {
  try {
    const query = { role: 'cashier' };
    if (req.query.branch) query.branch = req.query.branch;
    const cashiers = await User.find(query).sort({ name: 1 }).populate('branch', 'name');
    res.json({ cashiers });
  } catch (err) {
    next(err);
  }
}

// POST /api/cashiers  { name, username, password, branch }
async function create(req, res, next) {
  try {
    const { name, username, password, branch } = req.body;
    if (!name || !username || !password) {
      return res.status(400).json({ message: 'Name, username and password are required' });
    }
    if (!branch) {
      return res.status(400).json({ message: 'Please assign the cashier to a branch' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const hash = await bcrypt.hash(password, 10);
    const cashier = await User.create({
      name,
      username: username.trim().toLowerCase(),
      password: hash,
      role: 'cashier',
      branch,
    });
    await cashier.populate('branch', 'name');

    await logAction({
      user: req.user,
      action: 'CASHIER_CREATED',
      description: `Created cashier account "${cashier.name}" (${cashier.username})`,
    });

    res.status(201).json({ cashier });
  } catch (err) {
    next(err);
  }
}

// PUT /api/cashiers/:id  { name, username, branch }
async function update(req, res, next) {
  try {
    const cashier = await User.findOne({ _id: req.params.id, role: 'cashier' });
    if (!cashier) return res.status(404).json({ message: 'Cashier not found' });

    if (req.body.name) cashier.name = req.body.name;
    if (req.body.username) cashier.username = req.body.username.trim().toLowerCase();
    if (req.body.branch) cashier.branch = req.body.branch;
    await cashier.save();
    await cashier.populate('branch', 'name');

    await logAction({
      user: req.user,
      action: 'CASHIER_UPDATED',
      description: `Updated cashier account "${cashier.name}"`,
    });

    res.json({ cashier });
  } catch (err) {
    next(err);
  }
}

// PUT /api/cashiers/:id/status  { active: boolean }
async function setActive(req, res, next) {
  try {
    const cashier = await User.findOne({ _id: req.params.id, role: 'cashier' });
    if (!cashier) return res.status(404).json({ message: 'Cashier not found' });

    cashier.active = Boolean(req.body.active);
    await cashier.save();

    await logAction({
      user: req.user,
      action: cashier.active ? 'CASHIER_ENABLED' : 'CASHIER_DISABLED',
      description: `${cashier.active ? 'Enabled' : 'Disabled'} cashier account "${cashier.name}"`,
    });

    res.json({ cashier });
  } catch (err) {
    next(err);
  }
}

// POST /api/cashiers/:id/reset-password  { newPassword }
async function resetPassword(req, res, next) {
  try {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    const cashier = await User.findOne({ _id: req.params.id, role: 'cashier' });
    if (!cashier) return res.status(404).json({ message: 'Cashier not found' });

    cashier.password = await bcrypt.hash(newPassword, 10);
    await cashier.save();

    await logAction({
      user: req.user,
      action: 'CASHIER_PASSWORD_RESET',
      description: `Reset password for cashier "${cashier.name}"`,
    });

    res.json({ message: 'Password reset' });
  } catch (err) {
    next(err);
  }
}

// GET /api/cashiers/:id/sales?range=today|week|month
async function sales(req, res, next) {
  try {
    const cashier = await User.findOne({ _id: req.params.id, role: 'cashier' });
    if (!cashier) return res.status(404).json({ message: 'Cashier not found' });

    const cashierSales = await Sale.find({ 'cashier.id': cashier._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({ cashier, sales: cashierSales });
  } catch (err) {
    next(err);
  }
}

module.exports = { list, create, update, setActive, resetPassword, sales };
