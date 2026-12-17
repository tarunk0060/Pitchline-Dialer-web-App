// Rebuilds the TEST database (DB_NAME_TEST, default business_dialer_test) from migrations + seeders before the suite.
module.exports = async function setup() {
  process.env.NODE_ENV = 'test';
  process.env.TELEPHONY_MODE = 'mock';
  const { sequelize } = require('../src/models');
  const { migrator } = require('../src/db/migrator');
  const { seedCore } = require('../src/seeders/lib/core');
  const { seedDemo } = require('../src/seeders/lib/demo');
  await migrator().down({ to: 0 });
  await migrator().up();
  await seedCore();
  await seedDemo();
  await sequelize.close();
};
