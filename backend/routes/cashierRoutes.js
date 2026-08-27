const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/cashierController');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');

router.use(requireAuth, requireRole('admin'));

router.get('/', ctrl.list);
router.post('/', ctrl.create);
router.put('/:id', ctrl.update);
router.put('/:id/status', ctrl.setActive);
router.post('/:id/reset-password', ctrl.resetPassword);
router.get('/:id/sales', ctrl.sales);

module.exports = router;
