const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/productController');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');

router.use(requireAuth);

// Both roles can read the catalog (cashier needs it for the POS search screen).
router.get('/', requireRole('admin', 'cashier'), ctrl.list);
router.get('/barcode/:code', requireRole('admin', 'cashier'), ctrl.getByBarcode);
router.get('/:id', requireRole('admin', 'cashier'), ctrl.getOne);

// Only admins can change the catalog.
router.post('/', requireRole('admin'), ctrl.create);
router.put('/:id', requireRole('admin'), ctrl.update);
router.post('/:id/restock', requireRole('admin'), ctrl.restock);
router.delete('/:id', requireRole('admin'), ctrl.remove);

module.exports = router;
