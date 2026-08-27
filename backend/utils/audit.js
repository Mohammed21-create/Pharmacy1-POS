const AuditLog = require('../models/AuditLog');

/**
 * Writes an audit log entry. Failures are logged but never thrown, so a logging
 * problem can never block the real action (e.g. a sale or product update).
 */
async function logAction({ user, action, description }) {
  try {
    await AuditLog.create({
      user: { id: user?._id || user?.id, name: user?.name || 'System' },
      action,
      description,
    });
  } catch (err) {
    console.error('Failed to write audit log:', err.message);
  }
}

module.exports = { logAction };
