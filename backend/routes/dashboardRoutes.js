const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/dashboardController');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');

router.get('/summary', requireAuth, requireRole('admin'), ctrl.summary);

module.exports = router;
