import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function initKey(envVarName: string, fallbackEnvName?: string): Buffer {
  const configured = process.env[envVarName]?.trim() || (fallbackEnvName ? process.env[fallbackEnvName]?.trim() : '');
  if (configured && configured.length > 0) {
    if (IS_PRODUCTION && configured.length < 24) {
      throw new Error(`[SECURITY FATAL] Secret ${envVarName} is too weak for production (min 24 chars).`);
    }
    return crypto.createHash('sha256').update(configured).digest();
  }
  if (IS_PRODUCTION) {
    throw new Error(`[SECURITY FATAL] Missing required environment secret: ${envVarName}`);
  }
  return crypto.randomBytes(32);
}

const MASTER_KEY: Buffer = initKey('FIELD_ENCRYPTION_KEY');
const API_KEY_PEPPER: Buffer = initKey('API_KEY_PEPPER');
const MFA_PEPPER: Buffer = initKey('MFA_PEPPER', 'API_KEY_PEPPER');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

export interface PasswordHashResult {
  hash: string;
  salt: string;
}

/**
 * Redacts credentials, tokens, API keys, and connection URIs from logs/errors (F-11)
 */
export function redactSensitiveText(input: string): string {
  return String(input || '')
    .replace(/([a-zA-Z0-9+.-]+:\/\/)([^:@/\s]+):([^@/\s]+)@/g, '$1[REDACTED]:[REDACTED]@')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/\b(sk_live|sk_test|pk_live|pk_test|etz_live|etz_test|etz_sess|whsec)_[A-Za-z0-9_-]+/g, '$1_[REDACTED]')
    .replace(/("(?:password|token|secret|passcode|otp|apiKey|authorization|cookie)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2');
}

/**
 * Cryptographic Field-Level AES-256-GCM Encryption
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
 * Cryptographic Field-Level AES-256-GCM Decryption (fail-closed)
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
 * Keyed HMAC-SHA256 for secret API key storage
 */
export function hashApiKey(rawKey: string): string {
  return crypto.createHmac('sha256', API_KEY_PEPPER).update(rawKey).digest('hex');
}

/**
 * Keyed HMAC-SHA256 for MFA backup codes & OTPs with server pepper (F-16)
 */
export function hashPepperedSecretCode(code: string): string {
  const normalized = String(code || '').trim().replace(/\s+/g, '').toUpperCase();
  return crypto.createHmac('sha256', MFA_PEPPER).update(normalized).digest('hex');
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
 * Masks sensitive strings like MoMo numbers or National IDs
 */
export function maskSensitiveValue(value: string, visibleStart = 4, visibleEnd = 3): string {
  if (!value) return '****';
  if (value.length <= visibleStart + visibleEnd) {
    return '*'.repeat(Math.max(4, value.length));
  }
  return `${value.slice(0, visibleStart)}${'•'.repeat(Math.max(4, value.length - visibleStart - visibleEnd))}${value.slice(-visibleEnd)}`;
}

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

export function getCurrentTotpStep(): number {
  return Math.floor(Math.floor(Date.now() / 1000) / 30);
}

/**
 * RFC 6238 TOTP Generation
 */
export function generateTotp(secretBase32: string, stepOffset = 0): string {
  const key = base32ToBuffer(secretBase32);
  const counter = getCurrentTotpStep() + stepOffset;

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
 * Validates a 6-digit TOTP token with +/- 1 window tolerance AND enforces TOTP step replay protection (F-12).
 */
export function verifyTotpWithStep(
  secretBase32: string,
  token: string,
  lastAcceptedStep?: number | null
): { valid: boolean; step?: number; replayed?: boolean } {
  const cleanToken = (token || '').trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanToken)) return { valid: false };

  const currentStep = getCurrentTotpStep();
  const tokenBuf = Buffer.from(cleanToken, 'utf8');

  for (let window = -1; window <= 1; window++) {
    const generated = generateTotp(secretBase32, window);
    const genBuf = Buffer.from(generated, 'utf8');
    if (genBuf.length === tokenBuf.length && crypto.timingSafeEqual(genBuf, tokenBuf)) {
      const matchedStep = currentStep + window;
      if (typeof lastAcceptedStep === 'number' && matchedStep <= lastAcceptedStep) {
        return { valid: false, replayed: true, step: matchedStep };
      }
      return { valid: true, step: matchedStep };
    }
  }
  return { valid: false };
}

/**
 * Legacy helper preserved for utility calls
 */
export function verifyTotp(secretBase32: string, token: string): boolean {
  return verifyTotpWithStep(secretBase32, token).valid;
}

function isPrivateIpv4Parts(a: number, b: number, c: number): boolean {
  if (
    a === 0 || // 0.0.0.0/8
    a === 10 || // 10.0.0.0/8
    a === 127 || // 127.0.0.0/8 loopback
    (a === 100 && b >= 64 && b <= 127) || // CGNAT 100.64.0.0/10
    (a === 169 && b === 254) || // Link-local / Cloud Metadata 169.254.0.0/16
    (a === 172 && b >= 16 && b <= 31) || // RFC1918 172.16.0.0/12
    (a === 192 && b === 0 && c === 0) || // IETF Protocol 192.0.0.0/24
    (a === 192 && b === 0 && c === 2) || // TEST-NET-1
    (a === 192 && b === 168) || // RFC1918 192.168.0.0/16
    (a === 198 && (b === 18 || b === 19)) || // Benchmarking 198.18.0.0/15
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224 // Multicast (224.0.0.0/4) & Reserved/Broadcast (240.0.0.0/4)
  ) {
    return true;
  }
  return false;
}

/**
 * Evaluates whether an IPv4/IPv6 address belongs to loopback, link-local, metadata, or private ranges (F-06)
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const raw = String(ip || '').trim().toLowerCase().split('%')[0];
  if (!raw) return true;

  // Handle IPv4-mapped IPv6 dotted form: ::ffff:127.0.0.1
  const normalized = raw.replace(/^::ffff:/i, '');

  if (normalized === '::1' || normalized === '::' || normalized === '0.0.0.0') {
    return true;
  }

  // Handle IPv4-mapped IPv6 compact hex form e.g. ::ffff:7f00:1 or ::ffff:7f00:0001
  const hexMappedMatch = raw.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hexMappedMatch) {
    const hi = parseInt(hexMappedMatch[1], 16);
    const lo = parseInt(hexMappedMatch[2], 16);
    const a = (hi >> 8) & 0xff;
    const b = hi & 0xff;
    const c = (lo >> 8) & 0xff;
    return isPrivateIpv4Parts(a, b, c);
  }

  if (net.isIPv4(normalized)) {
    const [a, b, c] = normalized.split('.').map(Number);
    return isPrivateIpv4Parts(a, b, c);
  }

  // IPv6 checks: ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8), NAT64 (64:ff9b::), Teredo (2001:0::)
  if (
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb') ||
    normalized.startsWith('ff') ||
    normalized.startsWith('64:ff9b:') ||
    normalized === '::1' ||
    normalized.startsWith('0:0:0:0:0:0:0:1') ||
    normalized.startsWith('0:0:0:0:0:0:0:0')
  ) {
    return true;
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
      hostname.endsWith('.nip.io') ||
      hostname.endsWith('.sslip.io') ||
      hostname === 'metadata.google.internal' ||
      hostname === 'metadata'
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
 * Resolves external URL and returns validated pinned IP + family to prevent TOCTOU DNS rebinding (F-06)
 */
export async function resolveExternalUrlSafely(rawUrl: string): Promise<{
  valid: boolean;
  reason?: string;
  parsed?: URL;
  resolvedIp?: string;
  family?: 4 | 6;
}> {
  const syntaxCheck = validateWebhookUrlSyntax(rawUrl);
  if (!syntaxCheck.valid || !syntaxCheck.parsed) {
    return syntaxCheck;
  }

  const hostname = syntaxCheck.parsed.hostname.replace(/^\[|\]$/g, '');
  const ipVer = net.isIP(hostname);
  if (ipVer === 4 || ipVer === 6) {
    if (isPrivateOrReservedIp(hostname)) {
      return { valid: false, reason: 'Private or reserved IP target rejected.' };
    }
    return { valid: true, parsed: syntaxCheck.parsed, resolvedIp: hostname, family: ipVer };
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
    const primary = records[0];
    return {
      valid: true,
      parsed: syntaxCheck.parsed,
      resolvedIp: primary.address,
      family: primary.family === 6 ? 6 : 4,
    };
  } catch {
    return { valid: false, reason: 'DNS resolution failed for webhook endpoint.' };
  }
}

export async function validateExternalUrlAsync(rawUrl: string): Promise<{ valid: boolean; reason?: string; parsed?: URL }> {
  const res = await resolveExternalUrlSafely(rawUrl);
  return { valid: res.valid, reason: res.reason, parsed: res.parsed };
}

/**
 * Creates a cryptographically verifiable SHA-256 hash chain entry for financial audit logs
 */
export function computeAuditHashChain(previousHash: string, entryPayload: object): string {
  const data = `${previousHash}|${JSON.stringify(entryPayload)}`;
  return crypto.createHash('sha256').update(data).digest('hex');
}
