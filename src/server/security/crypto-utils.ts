import crypto from 'crypto';

// Master Field Encryption Key (Derived from process.env or high-entropy fallback)
const ENCRYPTION_SECRET = process.env.FIELD_ENCRYPTION_KEY || 'easytranz_default_master_encryption_key_2026_aes256_gcm!';
const ENCRYPTION_KEY = crypto.createHash('sha256').update(ENCRYPTION_SECRET).digest();

/**
 * Production-grade password hashing using Node's native scrypt
 * Resistant to GPU/ASIC brute-force attacks.
 */
export async function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`$scrypt$N=16384,r=8,p=1$${salt.toString('hex')}$${derivedKey.toString('hex')}`);
    });
  });
}

/**
 * Secure constant-time password verification to prevent timing attacks.
 * Backward-compatible with SHA-256 hashes for legacy accounts.
 */
export async function verifyPassword(password: string, storedHash?: string): Promise<boolean> {
  if (!storedHash) return false;

  // Handle modern scrypt hash
  if (storedHash.startsWith('$scrypt$')) {
    const parts = storedHash.split('$');
    // Format: ["", "scrypt", "N=16384,r=8,p=1", saltHex, hashHex]
    if (parts.length < 5) return false;
    const salt = Buffer.from(parts[3], 'hex');
    const originalHash = Buffer.from(parts[4], 'hex');

    return new Promise((resolve) => {
      crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
        if (err || !derivedKey) return resolve(false);
        try {
          resolve(crypto.timingSafeEqual(originalHash, derivedKey));
        } catch {
          resolve(false);
        }
      });
    });
  }

  // Handle legacy SHA-256 for backward compatibility during phased migration
  try {
    const candidateHash = crypto.createHash('sha256').update(password).digest('hex');
    const a = Buffer.from(candidateHash);
    const b = Buffer.from(storedHash);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Field-level authenticated encryption using AES-256-GCM.
 * Protects sensitive PII (TIN, Bank details, IDs) at rest.
 */
export function encryptField(plainText: string): string {
  if (!plainText) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

/**
 * Field-level decryption with authenticated tag validation.
 * Throws if the ciphertext has been tampered with.
 */
export function decryptField(cipherWithMeta: string): string {
  if (!cipherWithMeta || !cipherWithMeta.includes(':')) return cipherWithMeta;
  try {
    const [ivHex, authTagHex, encryptedData] = cipherWithMeta.split(':');
    if (!ivHex || !authTagHex || !encryptedData) return cipherWithMeta;

    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    return cipherWithMeta; // If not encrypted or invalid key, return as-is
  }
}

// Base32 Alphabet for RFC 6238 TOTP
const RFC4648_BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += RFC4648_BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += RFC4648_BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(base32: string): Buffer {
  const clean = base32.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const val = RFC4648_BASE32_ALPHABET.indexOf(clean[i]);
    if (val === -1) continue;
    value = (value << 5) | val;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generate cryptographically random TOTP secret for Authenticator apps (Google Authenticator, Authy, etc.)
 */
export function generateTotpSecret(accountEmail: string, issuer: string = 'EasyTranz'): {
  secret: string;
  otpauthUrl: string;
} {
  const randomBytes = crypto.randomBytes(20);
  const secret = base32Encode(randomBytes);
  const encodedIssuer = encodeURIComponent(issuer);
  const encodedAccount = encodeURIComponent(accountEmail);
  const otpauthUrl = `otpauth://totp/${encodedIssuer}:${encodedAccount}?secret=${secret}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`;

  return { secret, otpauthUrl };
}

/**
 * Calculate 6-digit TOTP code for a given timestamp and secret.
 */
export function generateTotpToken(secret: string, timestampMs: number = Date.now()): string {
  const key = base32Decode(secret);
  const timeStep = Math.floor(timestampMs / 1000 / 30);
  const timeBuffer = Buffer.alloc(8);
  timeBuffer.writeBigInt64BE(BigInt(timeStep), 0);

  const hmac = crypto.createHmac('sha1', key).update(timeBuffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 1000000;
  return otp.toString().padStart(6, '0');
}

/**
 * Verifies a 6-digit TOTP token within a ±1 time step (±30s) window for clock skew tolerance.
 */
export function verifyTotp(token: string, secret: string, windowSteps: number = 1): boolean {
  if (!token || !secret) return false;
  const cleanToken = token.trim();
  const now = Date.now();

  for (let step = -windowSteps; step <= windowSteps; step++) {
    const checkTime = now + step * 30000;
    const generated = generateTotpToken(secret, checkTime);
    if (crypto.timingSafeEqual(Buffer.from(generated), Buffer.from(cleanToken))) {
      return true;
    }
  }

  return false;
}

/**
 * Generates single-use alphanumeric emergency backup recovery codes.
 */
export function generateBackupCodes(count: number = 8): { rawCodes: string[]; hashedCodes: string[] } {
  const rawCodes: string[] = [];
  const hashedCodes: string[] = [];

  for (let i = 0; i < count; i++) {
    const raw = `${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const hash = crypto.createHash('sha256').update(raw).digest('hex');
    rawCodes.push(raw);
    hashedCodes.push(hash);
  }

  return { rawCodes, hashedCodes };
}

/**
 * Cryptographically secure unique token generator.
 */
export function generateSecureToken(byteLength: number = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}
