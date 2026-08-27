const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { logAction } = require('../utils/audit');

function signToken(user) {
  return jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '12h',
  });
}

// POST /api/auth/login
async function login(req, res, next) {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ message: 'Username and password are required' });
    }

    const user = await User.findOne({ username: username.trim().toLowerCase() });
    if (!user || !user.active) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }

    user.lastLoginAt = new Date();
    await user.save();
    await user.populate('branch', 'name');

    if (user.role === 'cashier') {
      await logAction({ user, action: 'CASHIER_LOGIN', description: `${user.name} logged in` });
    }

    res.json({ token: signToken(user), user });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/logout (client discards the token; we just log it for cashiers)
async function logout(req, res, next) {
  try {
    if (req.user.role === 'cashier') {
      await logAction({
        user: req.user,
        action: 'CASHIER_LOGOUT',
        description: `${req.user.name} logged out`,
      });
    }
    res.json({ message: 'Logged out' });
  } catch (err) {
    next(err);
  }
}

// GET /api/auth/me
async function me(req, res) {
  await req.user.populate('branch', 'name');
  res.json({ user: req.user });
}

// POST /api/auth/change-password (any logged-in user changing their own password)
async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current and new password are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user._id);
    const match = await bcrypt.compare(currentPassword, user.password);
    if (!match) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();
    res.json({ message: 'Password updated' });
  } catch (err) {
    next(err);
  }
}

module.exports = { login, logout, me, changePassword };
