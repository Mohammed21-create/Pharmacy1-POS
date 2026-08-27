const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { login, logout, me, changePassword } = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');

// Slow down brute-force login attempts without blocking normal use.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { message: 'Too many login attempts. Try again in a few minutes.' },
});

router.post('/login', loginLimiter, login);
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, me);
router.post('/change-password', requireAuth, changePassword);

module.exports = router;
