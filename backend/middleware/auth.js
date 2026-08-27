const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Verifies the Bearer token on the Authorization header, loads the user, and
 * attaches it to req.user. Rejects disabled accounts even if their token is
 * still technically valid.
 */
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;

    if (!token) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.id);

    if (!user || !user.active) {
      return res.status(401).json({ message: 'Account not found or disabled' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired session' });
  }
}

module.exports = { requireAuth };
