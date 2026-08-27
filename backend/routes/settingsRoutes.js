const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/settingsController');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');

// Branding is needed on the login screen before anyone is signed in.
router.get('/', ctrl.get);
router.put('/', requireAuth, requireRole('admin'), ctrl.update);

module.exports = router;
