import 'dotenv/config';
import crypto from 'crypto';
import { db, closeDatabasePool, isDatabaseConfigured } from '../src/db/index.ts';
import { adminBootstrapTokens, adminCredentials } from '../src/db/schema.ts';
import { hashPassword, validatePasswordStrength } from '../src/server/security/crypto-utils.ts';

async function main() {
  const args = process.argv.slice(2);
  const mode = args[0] || 'token';

  if (!isDatabaseConfigured()) {
    console.error('Database configuration missing. Set DATABASE_URL or SQL_HOST/SQL_DB_NAME/SQL_USER.');
    process.exit(1);
  }

  if (mode === 'token') {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    await db.insert(adminBootstrapTokens).values({
      id: `boot_${crypto.randomBytes(8).toString('hex')}`,
      tokenHash,
      expiresAt,
      usedAt: null,
      createdAt: new Date(),
    });

    console.log('Generated single-use Admin Bootstrap Token (valid 24 hours):');
    console.log(rawToken);
  } else if (mode === 'create-admin') {
    const email = (args[1] || '').trim().toLowerCase();
    const password = args[2] || '';
    const name = args[3] || 'Platform Administrator';
    const role = args[4] || 'super_admin';

    if (!email || !password) {
      console.error('Usage: tsx scripts/provision-admin.ts create-admin <email> <password> [name] [role]');
      process.exit(1);
    }

    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      console.error(`Weak password: ${strength.reason}`);
      process.exit(1);
    }

    const id = `admin_${crypto.randomBytes(8).toString('hex')}`;
    const passwordHash = await hashPassword(password);

    await db
      .insert(adminCredentials)
      .values({
        id,
        email,
        name,
        role,
        passwordHash,
        passwordClaimed: true,
        mustEnrollMfa: true,
        lastLoginAt: new Date().toISOString(),
        updatedAt: new Date(),
      })
      .onConflictDoNothing();

    console.log(`Administrator provisioned: ${email} (role=${role}, MFA enrollment required at first login).`);
  } else {
    console.error('Unknown mode. Use "token" or "create-admin".');
    process.exit(1);
  }

  await closeDatabasePool();
}

main().catch(async (err) => {
  console.error('Admin provisioning script failed:', err?.message || err);
  await closeDatabasePool();
  process.exit(1);
});
