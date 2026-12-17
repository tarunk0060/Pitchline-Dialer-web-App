'use strict';
/** Selects the telephony provider from TELEPHONY_MODE (mock | live). There is no automatic fallback between them. */
const config = require('../../config');

function getProvider() {
  if (config.telephonyMode === 'live') return require('./vonageProvider');
  return require('./mockProvider');
}

module.exports = { getProvider, mode: () => config.telephonyMode };
