#!/usr/bin/env node
'use strict';
/**
 * Create the first Super Admin for a production database (no demo data).
 * Usage: npm run create-admin -- --email admin@company.com --name "First Last" --employee-id EMP001
 * A strong temporary password is printed once; it must be changed at first sign-in.
 */
const crypto = require('crypto');
const m = require('../models');
const { seedCore } = require('../seeders/lib/core');
const authService = require('../services/authService');

function arg(name) { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; }

(async () => {
  try {
    const email = (arg('email') || '').toLowerCase();
    const [first, ...rest] = String(arg('name') || 'Super Admin').split(' ');
    const employeeId = arg('employee-id') || 'EMP001';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Provide --email');
    await seedCore();
    const role = await m.Role.findOne({ where: { key: 'super_admin' } });
    if (await m.User.findOne({ where: { email } })) throw new Error('A user with this email already exists');
    const password = `${crypto.randomBytes(9).toString('base64url')}Aa1`;
    await m.User.create({ employee_id: employeeId, first_name: first, last_name: rest.join(' ') || null, email, role_id: role.id, password_hash: await authService.hashPassword(password), must_change_password: true, password_changed_at: new Date() });
    console.log(`Super Admin created: ${email}\nTemporary password (shown once): ${password}`);
  } catch (err) {
    console.error(`create-admin failed: ${err.message}`);
    process.exitCode = 1;
  } finally { await m.sequelize.close(); }
})();
