/**
 * Restricts a route to one or more roles. Must run after requireAuth.
 * Usage: requireRole('admin') or requireRole('admin', 'cashier')
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission to do that' });
    }
    next();
  };
}

module.exports = { requireRole };
