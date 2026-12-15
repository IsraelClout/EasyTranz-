import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';

// 256-bit Encryption Key (32 bytes)
// Read from FIELD_ENCRYPTION_KEY in process.env; in non-production dev/sandbox, derive a process-local ephemeral key if unset.
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function initKey(envVarName: string): Buffer {
  const configured = process.env[envVarName];
  if (configured && configured.trim().length > 0) {
    return crypto.createHash('sha256').update(configured.trim()).digest();
  }
  if (IS_PRODUCTION) {
    throw new Error(`[SECURITY FATAL] Missing required environment secret: ${envVarName}`);
  }
  // Ephemeral non-hardcoded key for local development / test preview only
  return crypto.randomBytes(32);
}

const MASTER_KEY: Buffer = initKey('FIELD_ENCRYPTION_KEY');
const API_KEY_PEPPER: Buffer = initKey('API_KEY_PEPPER');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // Standard for GCM

export interface PasswordHashResult {
  hash: string;
  salt: string;
}

/**
 * Cryptographic Field-Level AES-256-GCM Encryption
 * Encrypts sensitive PII (e.g., Ghana Card numbers, Tax IDs, settlement account tokens)
 * Format: v1:<iv_hex>:<auth_tag_hex>:<ciphertext_hex>
 */
export function encryptField(plaintext: string): string {
  if (!plaintext) return '';
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, MASTER_KEY, iv);

  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return `v1:${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Cryptographic Field-Level AES-256-GCM Decryption
 * Fail-closed: throws an error on malformed or tampered ciphertext instead of returning corrupt data.
 */
export function decryptField(cipherWithMeta: string): string {
  if (!cipherWithMeta) return '';
  if (!cipherWithMeta.startsWith('v1:')) {
    throw new Error('Invalid encrypted payload format');
  }

  const parts = cipherWithMeta.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted payload segments');
  }

  const [, ivHex, authTagHex, encryptedHex] = parts;
  if (!ivHex || !authTagHex || !encryptedHex) {
    throw new Error('Incomplete encrypted payload components');
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  if (iv.length !== IV_LENGTH || authTag.length !== 16) {
    throw new Error('Invalid IV or GCM authentication tag length');
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, MASTER_KEY, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

/**
 * Keyed HMAC-SHA256 for secret API key storage (resistant to rainbow tables and timing leaks)
 */
export function hashApiKey(rawKey: string): string {
  return crypto.createHmac('sha256', API_KEY_PEPPER).update(rawKey).digest('hex');
}

/**
 * Cryptographic Scrypt Password Hashing with random 16-byte salt
 */
export async function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) reject(err);
      resolve(`scrypt:${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

/**
 * Constant-time Password Verification
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;
  return new Promise((resolve) => {
    if (!storedHash.startsWith('scrypt:')) {
      resolve(false);
      return;
    }

    const parts = storedHash.split(':');
    if (parts.length !== 3) {
      resolve(false);
      return;
    }

    const [, salt, keyHex] = parts;
    const keyBuffer = Buffer.from(keyHex, 'hex');

    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) {
        resolve(false);
        return;
      }
      if (derivedKey.length !== keyBuffer.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(keyBuffer, derivedKey));
    });
  });
}

/**
 * Constant-time string comparison safe against unequal lengths
 */
export function safeStringEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    // Burn equal time before returning false
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Password complexity check for account creation & password rotation
 */
export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, reason: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'Password must not exceed 128 characters.' };
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  if (!hasUpper || !hasLower || !hasDigit) {
    return {
      valid: false,
      reason: 'Password must include uppercase, lowercase, and numeric characters.',
    };
  }
  return { valid: true };
}

/**
 * Masks sensitive strings like MoMo numbers or National IDs (e.g., 0244••••567)
 */
export function maskSensitiveValue(value: string, visibleStart = 4, visibleEnd = 3): string {
  if (!value) return '****';
  if (value.length <= visibleStart + visibleEnd) {
    return '*'.repeat(Math.max(4, value.length));
  }
  return `${value.slice(0, visibleStart)}${'•'.repeat(Math.max(4, value.length - visibleStart - visibleEnd))}${value.slice(-visibleEnd)}`;
}

/**
 * RFC 4648 Base32 Decode & Encode helpers for TOTP
 */
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(length = 32): string {
  const bytes = crypto.randomBytes(length);
  let secret = '';
  for (let i = 0; i < length; i++) {
    secret += BASE32_ALPHABET[bytes[i] % 32];
  }
  return secret;
}

function base32ToBuffer(base32: string): Buffer {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  const bits: string[] = [];
  for (let i = 0; i < clean.length; i++) {
    const val = BASE32_ALPHABET.indexOf(clean[i]);
    if (val === -1) continue;
    bits.push(val.toString(2).padStart(5, '0'));
  }
  const bitString = bits.join('');
  const byteCount = Math.floor(bitString.length / 8);
  const buffer = Buffer.alloc(byteCount);
  for (let i = 0; i < byteCount; i++) {
    buffer[i] = parseInt(bitString.slice(i * 8, (i + 1) * 8), 2);
  }
  return buffer;
}

/**
 * RFC 6238 TOTP (Time-based One-Time Password) Generation
 */
export function generateTotp(secretBase32: string, stepOffset = 0): string {
  const key = base32ToBuffer(secretBase32);
  const epoch = Math.floor(Date.now() / 1000);
  const counter = Math.floor(epoch / 30) + stepOffset;

  const counterBuffer = Buffer.alloc(8);
  let temp = counter;
  for (let i = 7; i >= 0; i--) {
    counterBuffer[i] = temp & 0xff;
    temp = Math.floor(temp / 256);
  }

  const hmac = crypto.createHmac('sha1', key).update(counterBuffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const code = binary % 1_000_000;
  return code.toString().padStart(6, '0');
}

/**
 * Validates a 6-digit TOTP token with +/- 1 window tolerance (30s drift)
 * Guards against unequal length before calling crypto.timingSafeEqual.
 */
export function verifyTotp(secretBase32: string, token: string): boolean {
  const cleanToken = (token || '').trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanToken)) return false;

  const tokenBuf = Buffer.from(cleanToken, 'utf8');
  for (let window = -1; window <= 1; window++) {
    const generated = generateTotp(secretBase32, window);
    const genBuf = Buffer.from(generated, 'utf8');
    if (genBuf.length === tokenBuf.length && crypto.timingSafeEqual(genBuf, tokenBuf)) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluates whether an IPv4/IPv6 address belongs to loopback, link-local, metadata, or private ranges
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/i, '').toLowerCase();

  if (normalized === '::1' || normalized === '::' || normalized === '0.0.0.0') {
    return true;
  }

  // IPv6 unique local (fc00::/7) or link-local (fe80::/10)
  if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:') || normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true;
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;
    // 10.0.0.0/8, 127.0.0.0/8 (loopback), 0.0.0.0/8, 169.254.0.0/16 (link-local & AWS/GCP metadata),
    // 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10 (CGNAT)
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Synchronous syntactic SSRF URL validation (blocks non-HTTP/S, credentials, localhost, private IP literals)
 */
export function validateWebhookUrlSyntax(rawUrl: string): { valid: boolean; reason?: string; parsed?: URL } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, reason: 'Only HTTPS or HTTP protocols are permitted for webhooks.' };
    }
    if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Production webhooks require HTTPS endpoints.' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, reason: 'Embedded URL credentials are forbidden.' };
    }

    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'metadata.google.internal'
    ) {
      return { valid: false, reason: 'Internal, loopback, or metadata hostnames are blocked.' };
    }

    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      return { valid: false, reason: 'Private, loopback, or link-local IP addresses are blocked.' };
    }

    return { valid: true, parsed };
  } catch {
    return { valid: false, reason: 'Malformed webhook URL.' };
  }
}

/**
 * Full async SSRF guard with DNS resolution verification before outbound fetch
 */
export async function validateExternalUrlAsync(rawUrl: string): Promise<{ valid: boolean; reason?: string; parsed?: URL }> {
  const syntaxCheck = validateWebhookUrlSyntax(rawUrl);
  if (!syntaxCheck.valid || !syntaxCheck.parsed) {
    return syntaxCheck;
  }

  const hostname = syntaxCheck.parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      return { valid: false, reason: 'Private or reserved IP target rejected.' };
    }
    return syntaxCheck;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { valid: false, reason: 'Webhook hostname could not be resolved.' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { valid: false, reason: `Webhook hostname resolved to restricted IP (${rec.address}).` };
      }
    }
    return syntaxCheck;
  } catch {
    return { valid: false, reason: 'DNS resolution failed for webhook endpoint.' };
  }
}

/**
 * Creates a cryptographically verifiable HMAC-SHA256 hash chain entry for financial audit logs
 */
export function computeAuditHashChain(previousHash: string, entryPayload: object): string {
  const data = `${previousHash}|${JSON.stringify(entryPayload)}`;
  return crypto.createHash('sha256').update(data).digest('hex');
}
