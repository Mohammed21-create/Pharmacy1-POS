const AuditLog = require('../models/AuditLog');

// GET /api/audit-logs?limit=100
async function list(req, res, next) {
  try {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(limit).lean();
    res.json({ logs });
  } catch (err) {
    next(err);
  }
}

module.exports = { list };
