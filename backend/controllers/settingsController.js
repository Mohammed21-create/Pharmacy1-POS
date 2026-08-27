const Settings = require('../models/Settings');
const { logAction } = require('../utils/audit');

// Cap the inline logo so a giant upload can't bloat the settings document
// or slow down every page load that fetches branding.
const MAX_LOGO_BYTES = 250 * 1024; // ~250KB, generous for a small logo
const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

// GET /api/settings - public (used by the login screen before anyone is signed in)
async function get(req, res, next) {
  try {
    const settings = await Settings.getSingleton();
    res.json({ settings });
  } catch (err) {
    next(err);
  }
}

// PUT /api/settings  { pharmacyName, currencySymbol, primaryColor, accentColor, logoDataUrl }
async function update(req, res, next) {
  try {
    const { pharmacyName, currencySymbol, primaryColor, accentColor, logoDataUrl } = req.body;

    if (primaryColor !== undefined && primaryColor !== '' && !HEX_COLOR_RE.test(primaryColor)) {
      return res.status(400).json({ message: 'Brand color must be a hex value like #10514f' });
    }
    if (accentColor !== undefined && accentColor !== '' && !HEX_COLOR_RE.test(accentColor)) {
      return res.status(400).json({ message: 'Accent color must be a hex value like #c08a2e' });
    }
    if (logoDataUrl && logoDataUrl.length > MAX_LOGO_BYTES) {
      return res.status(400).json({ message: 'Logo image is too large - please use a smaller file' });
    }
    if (logoDataUrl && !/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/.test(logoDataUrl)) {
      return res.status(400).json({ message: 'Logo must be a PNG, JPEG, WEBP or SVG image' });
    }

    const settings = await Settings.getSingleton();
    if (pharmacyName !== undefined) settings.pharmacyName = pharmacyName.trim() || 'Pharmacy';
    if (currencySymbol !== undefined) settings.currencySymbol = currencySymbol.trim() || '$';
    if (primaryColor) settings.primaryColor = primaryColor;
    if (accentColor) settings.accentColor = accentColor;
    if (logoDataUrl !== undefined) settings.logoDataUrl = logoDataUrl; // '' clears the logo
    await settings.save();

    await logAction({ user: req.user, action: 'SETTINGS_UPDATED', description: 'Updated pharmacy branding' });

    const io = req.app.get('io');
    io.emit('settings:updated', settings); // both admins and cashiers should re-theme live

    res.json({ settings });
  } catch (err) {
    next(err);
  }
}

module.exports = { get, update };
