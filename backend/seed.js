// Run once with: npm run seed
// Creates the initial admin account from the DEFAULT_ADMIN_* values in .env,
// plus a default branch so products/cashiers have somewhere to belong to.
// Safe to re-run - it will not duplicate either one.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const connectDB = require('./config/db');
const User = require('./models/User');
const Branch = require('./models/Branch');

async function seed() {
  await connectDB();

  let branch = await Branch.findOne();
  if (!branch) {
    branch = await Branch.create({ name: 'Main Branch' });
    console.log(`Created default branch: "${branch.name}" (${branch._id})`);
  } else {
    console.log(`Branch already exists: "${branch.name}". Nothing to do there.`);
  }

  const existingAdmin = await User.findOne({ role: 'admin' });
  if (existingAdmin) {
    console.log(`An admin account already exists (${existingAdmin.username}). Nothing to do.`);
    process.exit(0);
  }

  const username = (process.env.DEFAULT_ADMIN_USERNAME || 'admin').trim().toLowerCase();
  const password = process.env.DEFAULT_ADMIN_PASSWORD || 'ChangeMe123!';
  const name = process.env.DEFAULT_ADMIN_NAME || 'Administrator';

  const hash = await bcrypt.hash(password, 10);
  // Admin accounts oversee every branch, so no branch is assigned here.
  await User.create({ name, username, password: hash, role: 'admin', active: true });

  console.log('Admin account created:');
  console.log(`  username: ${username}`);
  console.log(`  password: ${password}`);
  console.log('Log in and change this password right away.');
  console.log('Then use Settings > Branches to add more branches, and Cashiers to assign accounts to them.');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
