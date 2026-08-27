const mongoose = require('mongoose');

// Singleton document - always read/written with _id: 'app_settings'.
const settingsSchema = new mongoose.Schema({
  _id: { type: String, default: 'app_settings' },
  pharmacyName: { type: String, default: 'Pharmacy' },
  currencySymbol: { type: String, default: '$' },
  primaryColor: { type: String, default: '#10514f' }, // main brand color (sidebar, buttons)
  accentColor: { type: String, default: '#c08a2e' }, // highlight/warning color
  // Small logo stored inline as a data URL (data:image/png;base64,...). Kept optional;
  // the settings route caps the upload size (see settingsController).
  logoDataUrl: { type: String, default: '' },
});

// Fetches the one settings document, creating it on first use. The very first
// creation seeds from .env (PHARMACY_NAME/CURRENCY_SYMBOL) so an existing
// deployment's configured name/currency still applies until an admin changes
// it from the Settings screen - after that, the database is the source of truth.
settingsSchema.statics.getSingleton = async function () {
  let settings = await this.findById('app_settings');
  if (!settings) {
    settings = await this.create({
      _id: 'app_settings',
      pharmacyName: process.env.PHARMACY_NAME || 'Pharmacy',
      currencySymbol: process.env.CURRENCY_SYMBOL || '$',
    });
  }
  return settings;
};

module.exports = mongoose.model('Settings', settingsSchema);
