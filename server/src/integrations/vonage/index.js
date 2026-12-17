'use strict';
/** Vonage Business Communications integration layer — one service per documented API. */
module.exports = {
  auth: require('./auth'),
  telephony: require('./telephony'),
  callRecording: require('./callRecording'),
  callRecordingIndia: require('./callRecordingIndia'),
  provisioning: require('./provisioning'),
  reports: require('./reports'),
  integrationSuite: require('./integrationSuite'),
  webhooks: require('./webhooks'),
  callSync: require('./callSync'),
  capabilities: require('./capabilities'),
};
