const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/saleController');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');

router.use(requireAuth);

router.post('/', requireRole('cashier'), ctrl.complete);
router.get('/', requireRole('admin', 'cashier'), ctrl.list);
router.get('/summary', requireRole('admin', 'cashier'), ctrl.summary);
router.get('/:id', requireRole('admin', 'cashier'), ctrl.getOne);

module.exports = router;
