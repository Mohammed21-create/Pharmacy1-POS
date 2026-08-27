const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/auditController');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');

router.get('/', requireAuth, requireRole('admin'), ctrl.list);

module.exports = router;
