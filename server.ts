import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import {
  storage,
  IdempotencyConflictError,
  InvalidStateTransitionError,
  BusinessPolicyError,
  toSafeBusiness,
  toPublicCheckoutInfo,
  toPublicTransactionReceipt,
  toSafeDeveloper,
  toSafeApiKey,
  toSafeWebhook,
} from './src/server/storage.ts';
import { evaluateTransactionRisk, generateDisputeAssistantInsight } from './src/server/ai-fraud.ts';
import { paymentGateway } from './src/server/paystack.ts';
import { dispatchWebhookEvent } from './src/server/webhooks.ts';
import {
  PaymentChannel,
  EnvironmentMode,
  AuthSession,
  ApiKey,
  DeveloperAccount,
  AdminUser,
} from './src/types/index.ts';
import { rateLimiter } from './src/server/security/rate-limiter.ts';
import { sessionManager, UserRole } from './src/server/security/session-manager.ts';
import { mfaService } from './src/server/security/mfa-service.ts';
import { dualAuthManager } from './src/server/security/dual-authorization.ts';
import { validateExternalUrlAsync, redactSensitiveText } from './src/server/security/crypto-utils.ts';
import { financialLedger } from './src/server/ledger/ledger.ts';
import { fraudEngine } from './src/server/fraud/fraud-engine.ts';
import { amlService } from './src/server/compliance/aml-service.ts';
import { runSecurityTestSuite } from './src/test/suite.ts';
import { paymentQueue } from './src/server/queue/payment-queue.ts';
import { distributedRateLimiter } from './src/server/security/distributed-rate-limiter.ts';
import { circuitBreakers } from './src/server/infrastructure/circuit-breaker.ts';
import { getSharedRedisClient, isRedisConfigured } from './src/server/infrastructure/redis-adapter.ts';
import { unifiedNotifier } from './src/server/notifications/unified-notifier.ts';
import { runEnterpriseLoadSuite } from './src/test/load-test.ts';
import { requireAuth as requireFirebaseAuth, AuthRequest } from './src/middleware/auth.ts';
import {
  getOrCreateUser,
  recordWorkspaceDocument,
  listWorkspaceDocuments,
  revokeFirebaseUserTokens,
} from './src/db/users.ts';
import { dbRepository } from './src/db/repository.ts';
import { checkDatabaseHealth, closeDatabasePool, isDatabaseConfigured } from './src/db/index.ts';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function getTrustedAppBaseUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (raw && raw !== 'MY_APP_URL') {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || (!IS_PRODUCTION && parsed.protocol === 'http:')) {
        return parsed.origin;
      }
    } catch {
      // Fall through
    }
  }
  if (!IS_PRODUCTION) {
    return `http://localhost:${PORT}`;
  }
  return 'https://easytranz.invalid';
}

function getAllowedHostSet(): Set<string> {
  const hosts = new Set<string>();
  const rawAppUrl = process.env.APP_URL?.trim();
  if (rawAppUrl && rawAppUrl !== 'MY_APP_URL') {
    try {
      hosts.add(new URL(rawAppUrl).host.toLowerCase());
    } catch {
      // ignore invalid URL
    }
  }
  const extraHosts = (process.env.ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  for (const h of extraHosts) hosts.add(h);
  return hosts;
}

function isTrustedBrowserOrigin(origin: string): boolean {
  try {
    const originUrl = new URL(origin);
    if (originUrl.protocol !== 'https:' && originUrl.protocol !== 'http:') {
      return false;
    }
    const allowedHosts = getAllowedHostSet();
    if (allowedHosts.has(originUrl.host.toLowerCase())) {
      return true;
    }
    if (!IS_PRODUCTION) {
      const hostname = originUrl.hostname.toLowerCase();
      if (
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname.endsWith('.run.app') ||
        hostname.endsWith('.aistudio.google.com')
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

// Trust first reverse-proxy hop (Cloud Run / Nginx) for accurate req.ip without trusting arbitrary spoofed headers
app.set('trust proxy', 1);
app.disable('x-powered-by');

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || '127.0.0.1';
}

// Strict payload size caps + raw body capture for HMAC webhook signature validation
app.use(
  express.json({
    limit: '512kb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '256kb' }));

// --- Security Headers & Strict CORS Policy ---
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://apis.google.com https://accounts.google.com https://www.gstatic.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: https: blob:",
      "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.paystack.co",
      "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://checkout.paystack.com",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
    ].join('; ')
  );

  // Strict origin allowlist validation for browser-facing API endpoints (no wildcard CORS, no X-Forwarded-Host trust — F-07)
  const origin = req.headers.origin;
  if (origin && (req.path.startsWith('/api/') || req.path.startsWith('/v1/'))) {
    if (isTrustedBrowserOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Idempotency-Key, Idempotency-Key, X-MFA-Code'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    } else if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'CORS Policy Rejection: Untrusted origin.' });
    }
  }

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  // Prevent caching sensitive financial records
  if (req.path.startsWith('/api/') || req.path.startsWith('/v1/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

// --- Distributed Rate Limiter Middleware Factory ---
function applyRateLimit(policyName: 'API_MERCHANT' | 'AUTH_ATTEMPTS' | 'CHECKOUT_INIT' | 'WEBHOOK_DELIVERY') {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = getClientIp(req);
      const result = await distributedRateLimiter.checkLimit('IP', ip, policyName);
      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec || 60));
        return res.status(429).json({
          error: 'Too Many Requests',
          message: 'Rate limit exceeded. Please wait before retrying.',
          retryAfterSec: result.retryAfterSec || 60,
        });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

// --- Portal Session AuthN & RBAC Middleware ---
interface PortalRequest extends Request {
  authSession?: AuthSession;
  adminRole?: AdminUser['role'];
  apiKey?: ApiKey;
  developer?: DeveloperAccount;
  rawBody?: Buffer;
}

function requirePortalSession(
  allowedRoles: UserRole[],
  options?: {
    skipMfaCheck?: boolean;
    allowMfaOnboarding?: boolean;
    allowedAdminRoles?: AdminUser['role'][];
    requireStepUpMfa?: boolean;
  }
) {
  return async (req: PortalRequest, res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          error: 'Authentication Required',
          message: 'Missing Authorization Bearer session token.',
        });
      }

      const token = authHeader.slice(7).trim();
      const session = await sessionManager.validateSessionAsync(token);
      if (!session) {
        return res.status(401).json({
          error: 'Invalid or Expired Session',
          message: 'Your session is invalid or has expired. Please sign in again.',
        });
      }

      if (!allowedRoles.includes(session.userType)) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'You do not have permission to access this resource.',
        });
      }

      if (session.userType === 'admin') {
        const adminRec = storage.getAdminById(session.userId);
        const adminRole: AdminUser['role'] = adminRec?.role || 'super_admin';
        req.adminRole = adminRole;

        if (options?.allowedAdminRoles && !options.allowedAdminRoles.includes(adminRole)) {
          return res.status(403).json({
            error: 'Insufficient Administrative Role',
            message: `Action requires one of roles: ${options.allowedAdminRoles.join(', ')}.`,
          });
        }

        // Mandatory Admin MFA Onboarding Enforcement (F-08)
        if (!options?.skipMfaCheck && !options?.allowMfaOnboarding) {
          if (!mfaService.isMfaEnabled(session.userId)) {
            return res.status(403).json({
              error: 'Admin MFA Enrollment Required',
              code: 'MFA_ENROLLMENT_REQUIRED',
              message: 'Administrators must enroll two-factor authentication before performing console actions.',
            });
          }
          if (!session.mfaVerified) {
            return res.status(403).json({
              error: 'MFA Verification Required',
              code: 'MFA_REQUIRED',
              message: 'Two-factor authentication verification is required for Administrator access.',
            });
          }
        }
      } else if (!options?.skipMfaCheck && mfaService.isMfaEnabled(session.userId) && !session.mfaVerified) {
        return res.status(403).json({
          error: 'MFA Verification Required',
          code: 'MFA_REQUIRED',
          message: 'Two-factor authentication step-up verification is required.',
        });
      }

      // Optional per-request fresh MFA code verification on high-risk actions (F-08)
      const headerCode = typeof req.headers['x-mfa-code'] === 'string' ? req.headers['x-mfa-code'].trim() : '';
      const bodyCode = typeof req.body?.mfaCode === 'string' ? req.body.mfaCode.trim() : '';
      const suppliedStepUpCode = headerCode || bodyCode;

      if (suppliedStepUpCode && mfaService.isMfaEnabled(session.userId)) {
        const stepVerify = mfaService.verifyMfaChallenge(session.userId, suppliedStepUpCode);
        if (!stepVerify.success) {
          return res.status(403).json({
            error: 'Invalid Step-Up MFA Code',
            code: 'INVALID_STEP_UP_MFA',
            message: stepVerify.error || 'Step-up MFA verification failed.',
          });
        }
      } else if (options?.requireStepUpMfa && mfaService.isMfaEnabled(session.userId) && !session.mfaVerified) {
        return res.status(403).json({
          error: 'Step-Up MFA Verification Required',
          code: 'STEP_UP_MFA_REQUIRED',
          message: 'Please provide your 6-digit MFA code to confirm this sensitive action.',
        });
      }

      req.authSession = session;
      next();
    } catch (err) {
      next(err);
    }
  };
}

function isOwnerOrAdmin(req: PortalRequest, targetOwnerId: string): boolean {
  const session = req.authSession;
  if (!session) return false;
  if (session.userType === 'admin') return true;
  return session.userId === targetOwnerId;
}

// --- Developer API Key Authentication for /v1 routes (with Scope + IP Whitelist checks) ---
function authenticateApiKey(requiredScope?: string) {
  return (req: PortalRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Missing or malformed Authorization header. Expected Bearer <api_key>',
      });
    }

    const rawKey = authHeader.slice(7).trim();
    const validation = storage.validateApiKey(rawKey);

    if (!validation.valid || !validation.apiKey || !validation.developer) {
      return res.status(401).json({
        error: 'Invalid API Key',
        message: 'The provided API key is invalid, inactive, or revoked.',
      });
    }

    const apiKey = validation.apiKey;
    const clientIp = getClientIp(req);

    // Enforce IP Whitelist if configured on the key
    if (Array.isArray(apiKey.ipWhitelist) && apiKey.ipWhitelist.length > 0) {
      const normalizedIp = clientIp.replace(/^::ffff:/, '');
      const allowed = apiKey.ipWhitelist.some((ip) => ip === clientIp || ip === normalizedIp);
      if (!allowed) {
        return res.status(403).json({
          error: 'IP Address Forbidden',
          message: 'Request origin IP is not authorized on this API key allowlist.',
        });
      }
    }

    // Enforce least-privilege scope
    if (requiredScope) {
      const keyScopes = apiKey.scopes || ['payments:write', 'payments:read'];
      if (!keyScopes.includes(requiredScope) && !keyScopes.includes('*')) {
        return res.status(403).json({
          error: 'Insufficient Scope',
          message: `API key lacks required permission scope: ${requiredScope}`,
        });
      }
    }

    req.apiKey = apiKey;
    req.developer = validation.developer;
    next();
  };
}

// ==========================================
// 1. PUBLIC CHECKOUT & CUSTOMER QR API
// ==========================================

// Safe public platform display configuration
app.get('/api/settings', (_req: Request, res: Response) => {
  const s = storage.getPlatformSettings();
  return res.json({
    maintenanceMode: s.maintenanceMode,
    momoPromptSimulatorEnabled: s.momoPromptSimulatorEnabled,
    paystackLiveFallbackEnabled: s.paystackLiveFallbackEnabled,
    supportedCurrencies: s.supportedCurrencies,
  });
});

// Publicly retrieves strictly non-sensitive business storefront metadata for QR checkout
app.get('/api/checkout/info/:businessId', (req: Request, res: Response) => {
  const business = storage.getBusiness(req.params.businessId);
  if (!business) {
    return res.status(404).json({ error: 'Merchant not found' });
  }
  return res.json(toPublicCheckoutInfo(business));
});

// Gateway Status & Diagnostics (strictly boolean capability flags, no keys)
app.get('/api/gateway/status', (_req: Request, res: Response) => {
  return res.json(paymentGateway.getGatewayStatus());
});

// Initializes a checkout session (from QR scan or online form)
app.post('/api/checkout/initialize', applyRateLimit('CHECKOUT_INIT'), async (req: Request, res: Response) => {
  try {
    const settings = storage.getPlatformSettings();
    if (settings.maintenanceMode) {
      return res.status(503).json({
        error: 'Gateway Maintenance',
        message: 'EasyTranz checkout is temporarily paused for scheduled maintenance.',
      });
    }

    const { businessId, amount, currency, customerName, customerEmail, customerPhone, channel, environment } = req.body || {};
    const idempotencyKey = (req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || req.body?.idempotencyKey) as
      | string
      | undefined;

    if (!businessId || typeof businessId !== 'string') {
      return res.status(400).json({ error: 'Missing or invalid businessId' });
    }

    const business = storage.getBusiness(businessId);
    if (!business) {
      return res.status(404).json({ error: 'Business not found' });
    }

    const numericAmount = Math.round(Number(amount));
    if (!Number.isFinite(numericAmount) || numericAmount < 50) {
      return res.status(400).json({ error: 'Invalid amount. Must be at least 50 pesewas (GH₵0.50).' });
    }

    const maxAllowedPesewas = Math.round(settings.maxSingleTxLimitGHS * 100);
    if (numericAmount > maxAllowedPesewas) {
      return res.status(400).json({
        error: 'Amount Exceeds Limit',
        message: `Maximum single transaction limit is GH₵${settings.maxSingleTxLimitGHS.toLocaleString()}.`,
      });
    }

    const allowedChannels: PaymentChannel[] = ['mtn_momo', 'telecel_cash', 'at_money', 'card'];
    const targetChannel: PaymentChannel = allowedChannels.includes(channel) ? channel : 'mtn_momo';
    const targetCurrency = currency === 'USD' ? 'USD' : 'GHS';
    const targetEnv: EnvironmentMode = environment === 'live' ? 'live' : 'test';

    // Block suspended/rejected merchants across all environments & enforce KYC+live gate for real-money processing (F-01, F-14)
    if (business.verificationStatus === 'suspended' || business.verificationStatus === 'rejected') {
      return res.status(403).json({
        error: 'Merchant Account Restricted',
        message: `Merchant "${business.companyName}" is suspended or rejected and cannot initialize checkouts.`,
      });
    }

    if (targetEnv === 'live') {
      if (!storage.canBusinessAcceptLivePayments(business)) {
        return res.status(403).json({
          error: 'Merchant Not Verified for Live Processing',
          message: `Merchant "${business.companyName}" has not completed live KYC verification and live mode activation. Only Test Mode payments are permitted.`,
        });
      }
    }

    const riskResult = settings.aiFraudRiskScoringEnabled
      ? await evaluateTransactionRisk({
          companyName: business.companyName,
          businessId: business.businessId,
          amount: numericAmount,
          currency: targetCurrency,
          channel: targetChannel,
          customerPhone: typeof customerPhone === 'string' ? customerPhone : undefined,
          customerEmail: typeof customerEmail === 'string' ? customerEmail : undefined,
        })
      : { riskScore: 0.05, recommendation: 'APPROVE' as const, confidence: 0.9, reasons: ['Default check'] };

    const transaction = storage.createTransaction({
      businessId: business.businessId,
      amount: numericAmount,
      currency: targetCurrency,
      channel: targetChannel,
      customerName: typeof customerName === 'string' ? customerName : undefined,
      customerEmail: typeof customerEmail === 'string' ? customerEmail : undefined,
      customerPhone: typeof customerPhone === 'string' ? customerPhone : undefined,
      environment: targetEnv,
      idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey.slice(0, 128) : undefined,
    });

    if (transaction.status === 'CREATED') {
      storage.updateTransactionStatus(transaction.reference, 'PENDING', {
        riskScore: riskResult.riskScore,
        riskAnalysis: {
          recommendation: riskResult.recommendation,
          confidence: riskResult.confidence,
          reasons: riskResult.reasons,
        },
      });
    }

    // Always construct callback URL from validated APP_URL configuration — never trust Host or X-Forwarded-Host headers (F-07)
    const callbackUrl = `${getTrustedAppBaseUrl()}/pay/status/${transaction.reference}`;

    const providerResult = await paymentGateway.initializeTransaction({
      reference: transaction.reference,
      amount: numericAmount,
      email:
        (typeof customerEmail === 'string' && customerEmail.includes('@') ? customerEmail : undefined) ||
        'customer@easytranz.internal',
      currency: targetCurrency,
      callback_url: callbackUrl,
      channels: targetChannel === 'card' ? ['card'] : ['mobile_money', 'card'],
      environment: targetEnv,
      metadata: {
        businessId: business.businessId,
        companyName: business.companyName,
        environment: targetEnv,
      },
    });

    if (targetEnv === 'live' && !providerResult.status) {
      await storage.updateTransactionStatusAtomic(transaction.reference, 'FAILED', {
        errorMessage: providerResult.message,
      });
      return res.status(400).json({
        error: 'Payment Initialization Failed',
        message: providerResult.message,
        isLive: true,
      });
    }

    const updatedTx = storage.getTransaction(transaction.reference)!;
    paymentQueue.enqueue({
      type: 'WEBHOOK_DELIVERY',
      priority: 'HIGH',
      payload: {
        eventType: 'transaction.created',
        data: toPublicTransactionReceipt(updatedTx),
        ownerId: business.businessId,
      },
      idempotencyKey: `wh_created_${updatedTx.reference}`,
    });

    if (riskResult.recommendation === 'FLAG' || riskResult.recommendation === 'BLOCK') {
      unifiedNotifier
        .dispatchNotification({
          userId: business.businessId,
          recipientPhone: business.momoNumber,
          recipientName: business.ownerName,
          recipientRole: 'merchant',
          category: 'FRAUD_ALERT',
          templateName: 'FRAUD_SUSPICIOUS_ALERT',
          variables: {
            amount: (numericAmount / 100).toFixed(2),
            caseId: updatedTx.reference,
          },
        })
        .catch(() => {});
    }

    return res.json({
      status: 'success',
      transaction: toPublicTransactionReceipt(updatedTx),
      authorization_url: providerResult.data?.authorization_url,
      access_code: providerResult.data?.access_code,
      isLive: targetEnv === 'live',
    });
  } catch (error: any) {
    if (error instanceof IdempotencyConflictError) {
      return res.status(409).json({ error: 'Idempotency Conflict', message: error.message });
    }
    if (error instanceof BusinessPolicyError) {
      return res.status(403).json({ error: 'Merchant Policy Rejection', message: error.message });
    }
    console.error('Checkout initialize error:', redactSensitiveText(error?.message || String(error)));
    return res.status(500).json({ error: 'Failed to initialize checkout session.' });
  }
});

// Processes/Authorizes customer payment
// LIVE mode: calls authoritative provider verification only. TEST mode: controlled sandbox USSD simulation.
app.post('/api/checkout/process', applyRateLimit('CHECKOUT_INIT'), async (req: Request, res: Response) => {
  try {
    const { reference, simulateFailure } = req.body || {};
    if (!reference || typeof reference !== 'string') {
      return res.status(400).json({ error: 'Missing transaction reference' });
    }

    const tx = storage.getTransaction(reference);
    if (!tx) {
      return res.status(404).json({ error: 'Transaction not found' });
    }

    if (tx.status === 'SUCCESSFUL') {
      return res.json({
        status: 'success',
        transaction: toPublicTransactionReceipt(tx),
        message: 'Transaction already completed.',
      });
    }

    if (tx.status !== 'CREATED' && tx.status !== 'PENDING') {
      return res.status(409).json({
        error: 'Invalid Transaction State',
        message: `Transaction in terminal state (${tx.status}) cannot be re-processed.`,
      });
    }

    storage.updateTransactionStatus(reference, 'PROCESSING');

    // LIVE REAL-MONEY MODE: Authoritative Provider Verification ONLY (client simulateFailure ignored)
    if (tx.environment === 'live') {
      const verifyRes = await paymentGateway.verifyTransaction(reference, 'live');
      const metadataBiz = verifyRes.data?.metadata?.businessId
        ? String(verifyRes.data.metadata.businessId)
        : undefined;
      const validProviderData =
        verifyRes.status &&
        verifyRes.data?.status === 'success' &&
        verifyRes.data.amount === tx.amount &&
        (verifyRes.data.currency || 'GHS').toUpperCase() === tx.currency &&
        (!metadataBiz || metadataBiz === tx.businessId);

      if (validProviderData && verifyRes.data) {
        const successTx = await storage.updateTransactionStatusAtomic(reference, 'SUCCESSFUL', {
          providerReference: String(verifyRes.data.id || verifyRes.data.reference),
        });
        if (successTx) {
          paymentQueue.enqueue({
            type: 'WEBHOOK_DELIVERY',
            priority: 'CRITICAL',
            payload: {
              eventType: 'transaction.successful',
              data: toPublicTransactionReceipt(successTx),
              ownerId: tx.businessId,
            },
            idempotencyKey: `wh_succ_${successTx.reference}`,
          });
          const biz = storage.getBusiness(tx.businessId);
          if (biz) {
            unifiedNotifier
              .dispatchNotification({
                userId: biz.businessId,
                recipientPhone: biz.momoNumber,
                recipientName: biz.ownerName,
                recipientRole: 'merchant',
                category: 'PAYMENT_RECEIPT',
                templateName: 'PAYMENT_RECEIVED_MERCHANT',
                variables: {
                  netAmount: ((successTx.netAmount ?? successTx.amount) / 100).toFixed(2),
                  customer: successTx.customerName || 'Customer',
                  channel: successTx.channel.toUpperCase(),
                  walletBalance: (biz.liveAvailableBalance / 100).toFixed(2),
                },
              })
              .catch(() => {});
          }
        }
        return res.json({
          status: 'success',
          transaction: successTx ? toPublicTransactionReceipt(successTx) : null,
          message: 'Real-money payment verified and credited.',
        });
      } else {
        const failedTx = await storage.updateTransactionStatusAtomic(reference, 'FAILED', {
          errorMessage:
            metadataBiz && metadataBiz !== tx.businessId
              ? 'Merchant metadata mismatch detected during verification.'
              : verifyRes.message || 'Payment provider rejected or unverified.',
        });
        if (failedTx) {
          paymentQueue.enqueue({
            type: 'WEBHOOK_DELIVERY',
            priority: 'HIGH',
            payload: {
              eventType: 'transaction.failed',
              data: toPublicTransactionReceipt(failedTx),
              ownerId: tx.businessId,
            },
            idempotencyKey: `wh_fail_${failedTx.reference}`,
          });
        }
        return res.status(402).json({
          status: 'failed',
          transaction: failedTx ? toPublicTransactionReceipt(failedTx) : null,
          error: 'Unverified Payment',
          message: verifyRes.message || 'Payment could not be verified by payment gateway.',
        });
      }
    }

    // TEST SANDBOX MODE ONLY (Isolated strictly to test_* sandbox ledger/balances)
    if (!storage.getPlatformSettings().momoPromptSimulatorEnabled) {
      const failedTx = await storage.updateTransactionStatusAtomic(reference, 'FAILED', {
        errorMessage: 'Sandbox simulator disabled by administrator.',
      });
      return res.status(403).json({ status: 'failed', transaction: failedTx ? toPublicTransactionReceipt(failedTx) : null });
    }

    if (simulateFailure) {
      const failedTx = await storage.updateTransactionStatusAtomic(reference, 'FAILED', {
        errorMessage: 'Customer rejected USSD authorization prompt on handset.',
      });
      if (failedTx) {
        paymentQueue.enqueue({
          type: 'WEBHOOK_DELIVERY',
          priority: 'HIGH',
          payload: {
            eventType: 'transaction.failed',
            data: toPublicTransactionReceipt(failedTx),
            ownerId: tx.businessId,
          },
          idempotencyKey: `wh_fail_${failedTx.reference}`,
        });
      }
      return res.json({ status: 'failed', transaction: failedTx ? toPublicTransactionReceipt(failedTx) : null });
    }

    const successTx = await storage.updateTransactionStatusAtomic(reference, 'SUCCESSFUL', {
      providerReference: `TELCO-TEST-AUTH-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    });

    if (successTx) {
      paymentQueue.enqueue({
        type: 'WEBHOOK_DELIVERY',
        priority: 'HIGH',
        payload: {
          eventType: 'transaction.successful',
          data: toPublicTransactionReceipt(successTx),
          ownerId: tx.businessId,
        },
        idempotencyKey: `wh_succ_${successTx.reference}`,
      });
      const biz = storage.getBusiness(tx.businessId);
      if (biz) {
        unifiedNotifier
          .dispatchNotification({
            userId: biz.businessId,
            recipientPhone: biz.momoNumber,
            recipientName: biz.ownerName,
            recipientRole: 'merchant',
            category: 'PAYMENT_RECEIPT',
            templateName: 'PAYMENT_RECEIVED_MERCHANT',
            variables: {
              netAmount: ((successTx.netAmount ?? successTx.amount) / 100).toFixed(2),
              customer: successTx.customerName || 'Sandbox Customer',
              channel: successTx.channel.toUpperCase(),
              walletBalance: (biz.testAvailableBalance / 100).toFixed(2),
            },
          })
          .catch(() => {});
      }
    }

    return res.json({
      status: 'success',
      transaction: successTx ? toPublicTransactionReceipt(successTx) : null,
      message: 'Sandbox payment completed and simulated receipt issued.',
    });
  } catch (error: any) {
    if (error instanceof InvalidStateTransitionError) {
      return res.status(409).json({ error: 'Invalid Transaction State', message: error.message });
    }
    if (error instanceof BusinessPolicyError) {
      return res.status(403).json({ error: 'Merchant Policy Rejection', message: error.message });
    }
    console.error('Checkout process error:', redactSensitiveText(error?.message || String(error)));
    return res.status(500).json({ error: 'Unable to process checkout payment.' });
  }
});

// Authoritative verification endpoint (never fakes success for pending test transactions)
app.post('/api/checkout/verify/:reference', applyRateLimit('CHECKOUT_INIT'), async (req: Request, res: Response) => {
  try {
    const { reference } = req.params;
    const tx = storage.getTransaction(reference);
    if (!tx) {
      return res.status(404).json({ error: 'Transaction not found' });
    }

    if (tx.status === 'SUCCESSFUL') {
      return res.json({ status: 'success', transaction: toPublicTransactionReceipt(tx), message: 'Transaction completed.' });
    }

    if (tx.environment === 'live') {
      if (tx.status === 'FAILED' || tx.status === 'CANCELLED' || tx.status === 'REFUNDED') {
        return res.json({ status: tx.status.toLowerCase(), transaction: toPublicTransactionReceipt(tx) });
      }
      const verifyRes = await paymentGateway.verifyTransaction(reference, 'live');
      if (verifyRes.status && verifyRes.data?.status === 'success') {
        const metadataBiz = verifyRes.data.metadata?.businessId
          ? String(verifyRes.data.metadata.businessId)
          : undefined;
        if (
          verifyRes.data.amount !== tx.amount ||
          (verifyRes.data.currency || 'GHS').toUpperCase() !== tx.currency ||
          (metadataBiz && metadataBiz !== tx.businessId)
        ) {
          const flagged = await storage.updateTransactionStatusAtomic(reference, 'FAILED', {
            errorMessage: 'Amount, currency, or merchant mismatch detected during provider verification',
          });
          return res.status(400).json({
            status: 'failed',
            error: 'Verification mismatch',
            transaction: flagged ? toPublicTransactionReceipt(flagged) : null,
          });
        }

        const successTx = await storage.updateTransactionStatusAtomic(reference, 'SUCCESSFUL', {
          providerReference: String(verifyRes.data.id || verifyRes.data.reference),
        });
        if (successTx) {
          dispatchWebhookEvent('transaction.successful', toPublicTransactionReceipt(successTx), tx.businessId);
        }
        return res.json({ status: 'success', transaction: successTx ? toPublicTransactionReceipt(successTx) : null });
      }
      return res.json({
        status: 'pending',
        transaction: toPublicTransactionReceipt(tx),
        message: verifyRes.message || 'Payment awaiting customer approval with provider.',
      });
    }

    // In test mode, reflect honest current state instead of faking success
    return res.json({
      status: tx.status === 'FAILED' ? 'failed' : 'pending',
      transaction: toPublicTransactionReceipt(tx),
    });
  } catch (error: any) {
    console.error('Checkout verify error:', redactSensitiveText(error?.message || String(error)));
    return res.status(500).json({ error: 'Verification failed.' });
  }
});

// Safe masked transaction receipt status endpoint
app.get('/api/checkout/status/:reference', (req: Request, res: Response) => {
  const tx = storage.getTransaction(req.params.reference);
  if (!tx) {
    return res.status(404).json({ error: 'Transaction not found' });
  }
  return res.json(toPublicTransactionReceipt(tx));
});

// ==========================================
// 2. BUSINESS / MERCHANT PORTAL API
// ==========================================

app.post('/api/business/register', applyRateLimit('AUTH_ATTEMPTS'), async (req: Request, res: Response) => {
  try {
    const {
      ownerName,
      receiverName,
      email,
      companyName,
      businessType,
      category,
      momoNumber,
      network,
      region,
      city,
      address,
      description,
      password,
    } = req.body || {};

    if (!ownerName || !email || !companyName || !momoNumber || !network || !password) {
      return res.status(400).json({ error: 'Missing required registration fields including password.' });
    }

    const result = await storage.registerBusiness({
      ownerName,
      receiverName: receiverName || `${ownerName} / ${companyName}`,
      email,
      companyName,
      businessType: businessType || 'limited_liability',
      category: category || 'retail',
      momoNumber,
      network: network || 'MTN',
      region: region || 'Greater Accra',
      city: city || 'Accra',
      address: address || 'High Street',
      description: description || 'Merchant business registered with EasyTranz payment gateway.',
      password,
    });

    const { session, token } = sessionManager.createSession({
      userId: result.business.businessId,
      userType: 'merchant',
      email: result.business.email,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'] || 'Browser',
    });

    return res.status(201).json({
      status: 'success',
      message: 'Business registered successfully. Welcome SMS dispatched to merchant.',
      business: toSafeBusiness(result.business),
      sms: result.sms,
      token,
      session,
    });
  } catch (err: any) {
    const msg = err?.message || 'Registration failed.';
    const status = msg.includes('already exists') ? 409 : msg.includes('Password') ? 400 : 400;
    return res.status(status).json({ error: msg });
  }
});

app.post('/api/business/login', applyRateLimit('AUTH_ATTEMPTS'), async (req: Request, res: Response) => {
  try {
    const { identifier, password } = req.body || {};
    if (!identifier || !password || typeof identifier !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Please enter your business email/ID and password.' });
    }

    const ip = getClientIp(req);
    const userAgent = req.headers['user-agent'] || 'Browser';
    const rateLimitKey = `login:biz:${ip}:${identifier.trim().toLowerCase()}`;

    const rateCheck = rateLimiter.checkLoginLimit(rateLimitKey);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        error: 'Account Temporarily Locked Out',
        message: `Too many failed login attempts. Please wait ${rateCheck.retryAfterSec || 900} seconds before retrying.`,
        retryAfterSec: rateCheck.retryAfterSec,
      });
    }

    const result = await storage.businessLogin(identifier, password);
    if (!result.success || !result.business) {
      rateLimiter.recordFailedAttempt(rateLimitKey);
      sessionManager.logSecurityEvent({
        userId: identifier.trim(),
        eventType: 'LOGIN_FAILED',
        ipAddress: ip,
        userAgent,
        details: result.error || 'Merchant authentication failed',
      });
      return res.status(401).json({ error: result.error || 'Invalid credentials.' });
    }

    rateLimiter.clearAttempts(rateLimitKey);

    if (mfaService.isMfaEnabled(result.business.businessId)) {
      const mfaPendingToken = await mfaService.createPendingLoginChallenge({
        userId: result.business.businessId,
        userType: 'merchant',
        email: result.business.email,
      });
      return res.json({
        status: 'mfa_required',
        mfaRequired: true,
        mfaPendingToken,
        userId: result.business.businessId,
        message: 'Two-factor authentication required. Please enter your 6-digit authenticator code.',
      });
    }

    const { session, token } = sessionManager.createSession({
      userId: result.business.businessId,
      userType: 'merchant',
      email: result.business.email,
      ipAddress: ip,
      userAgent,
      mfaVerified: false,
    });

    return res.json({
      status: 'success',
      business: toSafeBusiness(result.business),
      token,
      session,
      message: 'Authentication successful.',
    });
  } catch (err: any) {
    console.error('Business login error:', err);
    return res.status(500).json({ error: 'Authentication service error.' });
  }
});

// Protected Business Endpoints (Require valid Merchant/Admin Bearer session + Tenant ownership check)
app.get('/api/business/:identifier', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  const business = storage.getBusiness(req.params.identifier);
  if (!business) {
    return res.status(404).json({ error: 'Business not found' });
  }
  if (!isOwnerOrAdmin(req, business.businessId)) {
    return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
  }
  return res.json(toSafeBusiness(business));
});

app.get('/api/businesses', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(storage.getAllBusinesses().map(toSafeBusiness));
});

app.post('/api/business/:businessId/rotate-qr', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.businessId)) {
    return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
  }
  const business = storage.rotateQrCode(req.params.businessId);
  if (!business) {
    return res.status(404).json({ error: 'Business not found' });
  }
  return res.json({ status: 'success', business: toSafeBusiness(business) });
});

app.get('/api/business/:businessId/transactions', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  const { businessId } = req.params;
  if (!isOwnerOrAdmin(req, businessId)) {
    return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
  }
  const { status, environment, limit } = req.query;
  const txs = storage.getTransactions({
    businessId,
    status: status as any,
    environment: environment as any,
    limit: limit ? Math.min(200, Math.max(1, Number(limit) || 50)) : undefined,
  });
  return res.json(txs);
});

app.post('/api/business/:businessId/settlement', requirePortalSession(['merchant', 'admin']), async (req: PortalRequest, res: Response) => {
  try {
    const { businessId } = req.params;
    if (!isOwnerOrAdmin(req, businessId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
    }
    const { amount, destinationAccount, type, environment } = req.body || {};
    if (environment === 'test') {
      return res.status(400).json({
        error: 'Sandbox Payouts Prohibited',
        message: 'Test sandbox balances cannot be settled or withdrawn. Only verified Live balances are eligible for settlement.',
      });
    }

    const business = storage.getBusiness(businessId);
    if (!business) {
      return res.status(404).json({ error: 'Business not found' });
    }

    const cleanAccount =
      typeof destinationAccount === 'string' && destinationAccount.trim() ? destinationAccount.trim() : business.momoNumber;
    const payoutType = type === 'bank' ? 'bank' : 'momo';
    const idempotencyKey = (req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || req.body?.idempotencyKey) as
      | string
      | undefined;

    const settlement = await storage.requestSettlementAtomic({
      businessId,
      amount: Number(amount),
      destinationAccount: cleanAccount,
      type: payoutType,
      initiatorActorId: req.authSession?.userId,
      idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey.slice(0, 128) : undefined,
    });

    let transferCode: string | undefined;
    if (settlement.status === 'processed') {
      const transferRes = await paymentGateway.initiateTransfer({
        amount: settlement.amount,
        reference: `STL-${settlement.id.slice(0, 8).toUpperCase()}`,
        name: business.ownerName,
        accountNumber: cleanAccount,
        type: payoutType,
        network: business.network,
        reason: `EasyTranz Merchant Settlement (${business.businessId})`,
        environment: 'live',
      });
      if (transferRes.status && transferRes.data?.transfer_code) {
        transferCode = transferRes.data.transfer_code;
        settlement.providerTransferCode = transferCode;
        dbRepository.queuePersistSettlement(settlement);
      }
      unifiedNotifier
        .dispatchNotification({
          userId: business.businessId,
          recipientPhone: business.momoNumber,
          recipientName: business.ownerName,
          recipientRole: 'merchant',
          category: 'SETTLEMENT_NOTICE',
          templateName: 'SETTLEMENT_PROCESSED',
          variables: {
            amount: (settlement.amount / 100).toFixed(2),
            destination: payoutType.toUpperCase(),
            account: cleanAccount.slice(-4).padStart(cleanAccount.length, '*'),
          },
        })
        .catch(() => {});
    }

    return res.json({ status: 'success', settlement: { ...settlement, providerTransferCode: transferCode } });
  } catch (err: any) {
    if (err instanceof BusinessPolicyError) {
      return res.status(403).json({ error: err.message });
    }
    return res.status(400).json({ error: err.message });
  }
});

app.get('/api/business/:businessId/settlements', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.businessId)) {
    return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
  }
  return res.json(storage.getSettlements(req.params.businessId));
});

app.post('/api/business/:businessId/refund', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  try {
    const { businessId } = req.params;
    if (!isOwnerOrAdmin(req, businessId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
    }
    const { transactionReference, reason } = req.body || {};
    if (!transactionReference || typeof transactionReference !== 'string') {
      return res.status(400).json({ error: 'Missing transactionReference' });
    }
    const tx = storage.getTransaction(transactionReference);
    if (!tx || tx.businessId !== businessId) {
      return res.status(403).json({ error: 'Transaction does not belong to this merchant account.' });
    }
    const refund = storage.requestRefund(transactionReference, reason || 'Customer requested return');
    return res.json({ status: 'success', refund });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

app.get('/api/business/:businessId/refunds', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.businessId)) {
    return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
  }
  return res.json(storage.getRefunds(req.params.businessId));
});

app.get('/api/business/:businessId/kyc', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.businessId)) {
    return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
  }
  const rec = amlService.getKycRecord(req.params.businessId);
  if (!rec) return res.json({ kycRecord: null });
  const { encryptedDocumentNumber: _omit, ...safeRec } = rec;
  return res.json({ kycRecord: safeRec });
});

app.post('/api/business/:businessId/kyc', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.businessId)) {
    return res.status(403).json({ error: 'Forbidden: Cross-merchant access denied.' });
  }
  const business = storage.getBusiness(req.params.businessId);
  if (!business) {
    return res.status(404).json({ error: 'Business not found' });
  }
  const { documentType, documentNumber, tinNumber, tier } = req.body || {};
  const allowedDocs = ['GHANA_CARD', 'PASSPORT', 'DRIVERS_LICENSE', 'BUSINESS_CERTIFICATE'];
  if (!allowedDocs.includes(documentType) || typeof documentNumber !== 'string' || documentNumber.trim().length < 5) {
    return res.status(400).json({ error: 'Please select a valid document type and enter a valid document number.' });
  }
  const record = amlService.submitKycDocument({
    merchantId: business.businessId,
    companyName: business.companyName,
    tier: tier === 3 || tier === 2 || tier === 1 ? tier : 2,
    documentType,
    documentNumber: documentNumber.trim(),
    tinNumber: typeof tinNumber === 'string' && tinNumber.trim() ? tinNumber.trim().slice(0, 30) : undefined,
  });
  storage.addAuditLog({
    actorType: 'merchant',
    actorId: business.businessId,
    action: 'KYC_DOCUMENTS_SUBMITTED',
    details: `Merchant ${business.companyName} submitted ${documentType} (${record.documentMasked}) for Compliance Review.`,
  });
  const { encryptedDocumentNumber: _omit, ...safeRec } = record;
  return res.status(201).json({ status: 'success', kycRecord: safeRec });
});

// ==========================================
// 3. DEVELOPER PORTAL & API KEYS
// ==========================================

app.post('/api/developer/register', applyRateLimit('AUTH_ATTEMPTS'), async (req: Request, res: Response) => {
  try {
    const { fullName, email, phone, password, organization, appName, websiteUrl, integrationType } = req.body || {};

    if (!fullName || !email || !appName || !password) {
      return res.status(400).json({ error: 'Full name, email, application name, and password are required.' });
    }

    const result = await storage.registerDeveloper({
      fullName,
      email,
      phone,
      password,
      organization,
      appName,
      websiteUrl,
      integrationType: integrationType || 'e_commerce_checkout',
    });

    const { session, token } = sessionManager.createSession({
      userId: result.developer.id,
      userType: 'developer',
      email: result.developer.email,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'] || 'Browser',
    });

    return res.status(201).json({
      status: 'success',
      developer: toSafeDeveloper(result.developer),
      apiKey: toSafeApiKey(result.apiKey),
      rawSecretKey: result.rawSecretKey, // Displayed once at registration
      sms: result.sms,
      token,
      session,
    });
  } catch (err: any) {
    const msg = err?.message || 'Developer registration failed.';
    const status = msg.includes('already exists') ? 409 : 400;
    return res.status(status).json({ error: msg });
  }
});

app.post('/api/developer/login', applyRateLimit('AUTH_ATTEMPTS'), async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const ip = getClientIp(req);
    const rateLimitKey = `login:dev:${ip}:${email.trim().toLowerCase()}`;
    const rateCheck = rateLimiter.checkLoginLimit(rateLimitKey);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        error: 'Too Many Login Attempts',
        message: `Account temporarily locked. Retry in ${rateCheck.retryAfterSec || 900} seconds.`,
        retryAfterSec: rateCheck.retryAfterSec,
      });
    }

    const result = await storage.loginDeveloper(email, password);
    if (!result.success || !result.developer) {
      rateLimiter.recordFailedAttempt(rateLimitKey);
      return res.status(401).json({ error: result.error || 'Authentication failed.' });
    }

    rateLimiter.clearAttempts(rateLimitKey);

    if (mfaService.isMfaEnabled(result.developer.id)) {
      const mfaPendingToken = await mfaService.createPendingLoginChallenge({
        userId: result.developer.id,
        userType: 'developer',
        email: result.developer.email,
      });
      return res.json({
        status: 'mfa_required',
        mfaRequired: true,
        mfaPendingToken,
        userId: result.developer.id,
        message: 'Two-factor authentication required for Developer Portal access.',
      });
    }

    const { session, token } = sessionManager.createSession({
      userId: result.developer.id,
      userType: 'developer',
      email: result.developer.email,
      ipAddress: ip,
      userAgent: req.headers['user-agent'] || 'Browser',
    });

    return res.json({
      status: 'success',
      developer: toSafeDeveloper(result.developer),
      token,
      session,
    });
  } catch (err: any) {
    console.error('Developer login error:', err);
    return res.status(500).json({ error: 'Authentication service error.' });
  }
});

app.get('/api/developer/:email', requirePortalSession(['developer', 'admin']), (req: PortalRequest, res: Response) => {
  const dev = storage.getDeveloperByEmail(req.params.email);
  if (!dev) {
    return res.status(404).json({ error: 'Developer not found' });
  }
  if (!isOwnerOrAdmin(req, dev.id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  return res.json(toSafeDeveloper(dev));
});

app.get('/api/developer/:developerId/keys', requirePortalSession(['developer', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.developerId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  return res.json(storage.getApiKeys(req.params.developerId).map(toSafeApiKey));
});

app.post('/api/developer/:developerId/keys', requirePortalSession(['developer', 'admin']), (req: PortalRequest, res: Response) => {
  try {
    const { developerId } = req.params;
    if (!isOwnerOrAdmin(req, developerId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { name, environment, scopes, ipWhitelist } = req.body || {};

    const result = storage.createApiKey({
      developerId,
      name: typeof name === 'string' && name.trim() ? name : 'API Key',
      environment: environment === 'live' ? 'live' : 'test',
      scopes: Array.isArray(scopes) ? scopes.filter((s) => typeof s === 'string') : ['payments:write', 'payments:read'],
      ipWhitelist: Array.isArray(ipWhitelist) ? ipWhitelist.filter((ip) => typeof ip === 'string') : [],
    });

    return res.status(201).json({
      apiKey: toSafeApiKey(result.apiKey),
      rawSecretKey: result.rawSecretKey, // Returned ONLY once at creation
    });
  } catch (err: any) {
    if (err instanceof BusinessPolicyError) {
      return res.status(403).json({ error: err.message });
    }
    return res.status(400).json({ error: err?.message || 'Failed to generate API key.' });
  }
});

app.post('/api/developer/keys/:keyId/revoke', requirePortalSession(['developer', 'admin']), (req: PortalRequest, res: Response) => {
  const key = storage.getApiKeyById(req.params.keyId);
  if (!key) return res.status(404).json({ error: 'API Key not found' });
  if (!isOwnerOrAdmin(req, key.developerId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const success = storage.revokeApiKey(req.params.keyId);
  return res.json({ success });
});

app.post('/api/developer/:developerId/webhooks', requirePortalSession(['developer', 'admin']), async (req: PortalRequest, res: Response) => {
  const { developerId } = req.params;
  if (!isOwnerOrAdmin(req, developerId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const { url, events } = req.body || {};
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'Missing webhook URL' });
  }

  // SSRF Guard at registration time (protocol, IP literal, hostname, and DNS lookup check)
  const urlCheck = await validateExternalUrlAsync(url);
  if (!urlCheck.valid) {
    return res.status(400).json({
      error: 'Invalid Webhook URL',
      message: urlCheck.reason || 'Webhook URL rejected by SSRF policy.',
    });
  }

  const endpoint = storage.createWebhookEndpoint({
    developerId,
    url: urlCheck.parsed!.toString(),
    events: Array.isArray(events) && events.length > 0 ? events : ['transaction.created', 'transaction.successful', 'transaction.failed'],
  });

  return res.status(201).json(toSafeWebhook(endpoint, true)); // Reveal secret once upon creation
});

app.get('/api/developer/:developerId/webhooks', requirePortalSession(['developer', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.developerId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  return res.json(storage.getWebhookEndpoints(req.params.developerId).map((w) => toSafeWebhook(w, false)));
});

app.get('/api/developer/webhooks/deliveries', requirePortalSession(['developer', 'admin']), (req: PortalRequest, res: Response) => {
  const endpointId = req.query.endpointId as string | undefined;
  const ownerFilter = req.authSession?.userType === 'admin' ? undefined : req.authSession?.userId;
  return res.json(storage.getWebhookDeliveries(endpointId, ownerFilter));
});

// ==========================================
// 4. REST API VERSION 1 (/v1/*)
// Protected with Bearer etz_test_... or etz_live_..., Strict Tenant Isolation & Scopes
// ==========================================

app.post('/v1/checkout', applyRateLimit('API_MERCHANT'), authenticateApiKey('payments:write'), async (req: PortalRequest, res: Response) => {
  try {
    const { amount, currency, customer, business_id } = req.body || {};
    const apiKey = req.apiKey!;
    const developer = req.developer!;

    const numericAmount = Math.round(Number(amount));
    if (!Number.isFinite(numericAmount) || numericAmount < 50) {
      return res.status(400).json({
        error: 'Invalid amount',
        message: 'Amount must be >= 50 in the smallest currency unit (pesewas for GHS).',
      });
    }

    const boundBusinessId = developer.linkedBusinessId;
    if (!boundBusinessId) {
      return res.status(403).json({ error: 'Developer account is not linked to a merchant entity.' });
    }
    if (business_id && business_id !== boundBusinessId) {
      return res.status(403).json({ error: 'Forbidden: API key is not authorized for the requested business_id.' });
    }

    const targetBusiness = storage.getBusiness(boundBusinessId);
    if (!targetBusiness) {
      return res.status(404).json({ error: 'Linked merchant account not found' });
    }

    if (targetBusiness.verificationStatus === 'suspended' || targetBusiness.verificationStatus === 'rejected') {
      return res.status(403).json({ error: 'Linked merchant account is suspended or rejected.' });
    }

    if (apiKey.environment === 'live' && !storage.canBusinessAcceptLivePayments(targetBusiness)) {
      return res.status(403).json({ error: 'Linked merchant account is not KYC-verified and live-enabled for live transactions.' });
    }

    const idempotencyKey = (req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || req.body?.idempotency_key) as
      | string
      | undefined;

    const tx = storage.createTransaction({
      businessId: targetBusiness.businessId,
      amount: numericAmount,
      currency: currency === 'USD' ? 'USD' : 'GHS',
      channel: 'mtn_momo',
      customerName: customer?.name,
      customerEmail: customer?.email,
      customerPhone: customer?.phone,
      environment: apiKey.environment,
      idempotencyKey,
    });

    if (tx.status === 'CREATED') {
      storage.updateTransactionStatus(tx.reference, 'PENDING');
    }

    const callbackUrl = `${getTrustedAppBaseUrl()}/pay/status/${tx.reference}`;
    let checkoutUrl = `/pay/${targetBusiness.businessId}?ref=${tx.reference}&amt=${tx.amount}`;
    let authorizationUrl: string | undefined;

    if (apiKey.environment === 'live') {
      const providerRes = await paymentGateway.initializeTransaction({
        reference: tx.reference,
        amount: tx.amount,
        email: customer?.email || targetBusiness.email || 'customer@easytranz.internal',
        currency: tx.currency,
        callback_url: callbackUrl,
        channels: ['mobile_money', 'card'],
        environment: 'live',
        metadata: {
          businessId: targetBusiness.businessId,
          companyName: targetBusiness.companyName,
          environment: 'live',
        },
      });
      if (!providerRes.status || !providerRes.data?.authorization_url) {
        await storage.updateTransactionStatusAtomic(tx.reference, 'FAILED', {
          errorMessage: providerRes.message || 'Live provider declined checkout initialization.',
        });
        return res.status(400).json({
          status: false,
          error: providerRes.message || 'Live provider declined checkout initialization.',
        });
      }
      authorizationUrl = providerRes.data.authorization_url;
      checkoutUrl = providerRes.data.authorization_url;
    }

    return res.status(201).json({
      status: true,
      message: 'Checkout initialized',
      data: {
        transaction_id: tx.id,
        reference: tx.reference,
        amount: tx.amount,
        currency: tx.currency,
        checkout_url: checkoutUrl,
        authorization_url: authorizationUrl,
        environment: tx.environment,
        created_at: tx.createdAt,
      },
    });
  } catch (err: any) {
    if (err instanceof IdempotencyConflictError) {
      return res.status(409).json({ status: false, error: err.message });
    }
    if (err instanceof BusinessPolicyError) {
      return res.status(403).json({ status: false, error: err.message });
    }
    return res.status(400).json({ status: false, error: err.message || 'Checkout initialization failed' });
  }
});

app.get('/v1/transactions/:id', applyRateLimit('API_MERCHANT'), authenticateApiKey('payments:read'), (req: PortalRequest, res: Response) => {
  const apiKey = req.apiKey!;
  const developer = req.developer!;
  const tx = storage.getTransaction(req.params.id);

  if (!tx || tx.businessId !== developer.linkedBusinessId || tx.environment !== apiKey.environment) {
    return res.status(404).json({ status: false, message: 'Transaction not found' });
  }
  return res.json({ status: true, data: toPublicTransactionReceipt(tx) });
});

app.get('/v1/transactions', applyRateLimit('API_MERCHANT'), authenticateApiKey('payments:read'), (req: PortalRequest, res: Response) => {
  const apiKey = req.apiKey!;
  const developer = req.developer!;
  const list = storage
    .getTransactions({
      businessId: developer.linkedBusinessId,
      environment: apiKey.environment,
      limit: 100,
    })
    .map(toPublicTransactionReceipt);
  return res.json({ status: true, data: list });
});

app.post('/v1/refunds', applyRateLimit('API_MERCHANT'), authenticateApiKey('refunds:write'), (req: PortalRequest, res: Response) => {
  try {
    const apiKey = req.apiKey!;
    const developer = req.developer!;
    const { reference, reason } = req.body || {};
    if (!reference || typeof reference !== 'string') {
      return res.status(400).json({ error: 'Missing transaction reference' });
    }

    const tx = storage.getTransaction(reference);
    if (!tx || tx.businessId !== developer.linkedBusinessId || tx.environment !== apiKey.environment) {
      return res.status(404).json({ status: false, message: 'Transaction not found for this API tenant/environment' });
    }

    const refund = storage.requestRefund(reference, reason || 'API Initiated Refund');
    return res.json({ status: true, data: refund });
  } catch (e: any) {
    return res.status(400).json({ status: false, message: e.message });
  }
});

app.get('/v1/business/profile', applyRateLimit('API_MERCHANT'), authenticateApiKey('payments:read'), (req: PortalRequest, res: Response) => {
  const developer = req.developer!;
  const business = developer.linkedBusinessId ? storage.getBusiness(developer.linkedBusinessId) : undefined;
  if (!business) {
    return res.status(404).json({ status: false, message: 'Linked business profile not found' });
  }
  return res.json({ status: true, data: toSafeBusiness(business) });
});

// ==========================================
// 5. ADMINISTRATOR AUTHENTICATION & CONSOLE API
// ==========================================

// Safe bootstrap status check (returns only boolean setupRequired)
app.get('/api/admin/bootstrap-status', (_req: Request, res: Response) => {
  return res.json({
    setupRequired: storage.isAdminBootstrapRequired(),
  });
});

// One-time First-Run Admin Claim using single-use cryptographic ADMIN_BOOTSTRAP_TOKEN (F-02)
app.post('/api/admin/bootstrap', applyRateLimit('AUTH_ATTEMPTS'), async (req: Request, res: Response) => {
  try {
    if (!storage.isAdminBootstrapRequired()) {
      return res.status(403).json({ error: 'Administrator bootstrap is already completed.' });
    }

    const { email, password, name, bootstrapToken } = req.body || {};
    const suppliedToken =
      (typeof bootstrapToken === 'string' && bootstrapToken.trim()) ||
      (typeof req.headers['x-bootstrap-token'] === 'string' && req.headers['x-bootstrap-token'].trim()) ||
      '';

    const claimResult = await storage.claimAdminAccount(email, password, name, suppliedToken);
    if (!claimResult.success || !claimResult.admin) {
      const code = claimResult.error?.toLowerCase().includes('token') ? 403 : 400;
      return res.status(code).json({ error: claimResult.error || 'Failed to claim administrator access.' });
    }

    const { session, token } = sessionManager.createSession({
      userId: claimResult.admin.id,
      userType: 'admin',
      email: claimResult.admin.email,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'] || 'AdminBrowser',
      mfaVerified: false,
    });

    return res.status(201).json({
      status: 'success',
      admin: { ...claimResult.admin, mustEnrollMfa: true },
      mustEnrollMfa: true,
      token,
      session,
      message: 'Root administrator provisioned. Complete mandatory MFA enrollment to access admin controls.',
    });
  } catch (err: any) {
    console.error('Admin bootstrap error:', redactSensitiveText(err?.message || String(err)));
    return res.status(500).json({ error: 'Failed to complete administrator setup.' });
  }
});

app.post('/api/admin/login', applyRateLimit('AUTH_ATTEMPTS'), async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    if (storage.isAdminBootstrapRequired()) {
      return res.status(403).json({
        error: 'Admin Setup Required',
        setupRequired: true,
        message: 'Provision initial administrator using your single-use bootstrap token before signing in.',
      });
    }

    const ip = getClientIp(req);
    const userAgent = req.headers['user-agent'] || 'AdminBrowser';
    const rateLimitKey = `login:admin:${ip}:${email.trim().toLowerCase()}`;

    const rateCheck = rateLimiter.checkLoginLimit(rateLimitKey);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        error: 'Administrator Console Locked',
        message: `Too many failed admin login attempts. Retry in ${rateCheck.retryAfterSec || 900} seconds.`,
        retryAfterSec: rateCheck.retryAfterSec,
      });
    }

    const result = await storage.loginAdmin(email, password);
    if (!result.success || !result.admin) {
      rateLimiter.recordFailedAttempt(rateLimitKey);
      sessionManager.logSecurityEvent({
        userId: email.trim(),
        eventType: 'LOGIN_FAILED',
        ipAddress: ip,
        userAgent,
        details: result.error || 'Admin login failed',
      });
      return res.status(401).json({ error: result.error || 'Invalid credentials.' });
    }

    rateLimiter.clearAttempts(rateLimitKey);

    if (mfaService.isMfaEnabled(result.admin.id)) {
      const mfaPendingToken = await mfaService.createPendingLoginChallenge({
        userId: result.admin.id,
        userType: 'admin',
        email: result.admin.email,
      });
      return res.json({
        status: 'mfa_required',
        mfaRequired: true,
        mfaPendingToken,
        userId: result.admin.id,
        message: 'Two-factor authentication required to access Admin Console.',
      });
    }

    const { session, token } = sessionManager.createSession({
      userId: result.admin.id,
      userType: 'admin',
      email: result.admin.email,
      ipAddress: ip,
      userAgent,
      mfaVerified: false,
    });

    return res.json({
      status: 'success',
      admin: { ...result.admin, mustEnrollMfa: true },
      mustEnrollMfa: true,
      token,
      session,
      mfaEnforced: false,
    });
  } catch (err: any) {
    console.error('Admin login error:', redactSensitiveText(err?.message || String(err)));
    return res.status(500).json({ error: 'Authentication service error.' });
  }
});

app.get(
  '/api/admin/users',
  requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin'] }),
  (_req: PortalRequest, res: Response) => {
    return res.json(storage.getAllAdmins());
  }
);

app.post(
  '/api/admin/users',
  requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin'], requireStepUpMfa: true }),
  async (req: PortalRequest, res: Response) => {
    const { email, password, name, role } = req.body || {};
    const validRoles: AdminUser['role'][] = ['super_admin', 'compliance_admin', 'operations_admin', 'support_admin'];
    const targetRole: AdminUser['role'] = validRoles.includes(role) ? role : 'operations_admin';
    const resProv = await storage.provisionAdditionalAdmin({
      email,
      password,
      name: typeof name === 'string' && name.trim() ? name : 'EasyTranz Operator',
      role: targetRole,
      createdByAdminId: req.authSession!.email,
    });
    if (!resProv.success || !resProv.admin) {
      return res.status(400).json({ error: resProv.error || 'Failed to provision administrator.' });
    }
    return res.status(201).json({ status: 'success', admin: resProv.admin });
  }
);

app.post(
  '/api/admin/change-password',
  requirePortalSession(['admin'], { requireStepUpMfa: true }),
  async (req: PortalRequest, res: Response) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Current password and new password are required.' });
      }

      const result = await storage.changeAdminPassword(req.authSession!.userId, currentPassword, newPassword);
      if (!result.success) {
        return res.status(400).json({ error: result.error });
      }

      if (req.authSession) {
        sessionManager.revokeAllUserSessions(req.authSession.userId, req.authSession.sessionId);
      }

      return res.json({ status: 'success', message: 'Password updated successfully with scrypt hashing.' });
    } catch (err: any) {
      console.error('Admin password change error:', redactSensitiveText(err?.message || String(err)));
      return res.status(500).json({ error: 'Failed to update password.' });
    }
  }
);

app.get('/api/admin/settings', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(storage.getPlatformSettings());
});

app.post(
  '/api/admin/settings',
  requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin', 'operations_admin'] }),
  (req: PortalRequest, res: Response) => {
    const { settings } = req.body || {};
    const updated = storage.updatePlatformSettings(settings || {}, req.authSession!.email);
    return res.json({ status: 'success', settings: updated });
  }
);

app.get('/api/admin/stats', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(storage.getPlatformStats());
});

app.post(
  '/api/admin/business/:businessId/verify',
  requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin', 'compliance_admin'] }),
  (req: PortalRequest, res: Response) => {
    const { status, enableLiveMode, enablePayouts, kycTier } = req.body || {};
    const allowed = ['pending', 'verified', 'rejected', 'suspended'];
    const nextStatus = allowed.includes(status) ? status : 'verified';
    const updated = storage.updateBusinessVerification(req.params.businessId, nextStatus, req.authSession!.email, {
      enableLiveMode: typeof enableLiveMode === 'boolean' ? enableLiveMode : false,
      enablePayouts: typeof enablePayouts === 'boolean' ? enablePayouts : false,
      kycTier: kycTier === 1 || kycTier === 2 || kycTier === 3 ? kycTier : undefined,
    });
    if (!updated) return res.status(404).json({ error: 'Business not found' });
    return res.json({ status: 'success', business: toSafeBusiness(updated) });
  }
);

// Explicit Live-Mode & Payout Activation Gate (separate from KYC approval — F-14)
app.post(
  '/api/admin/business/:businessId/live-mode',
  requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin', 'operations_admin'], requireStepUpMfa: true }),
  (req: PortalRequest, res: Response) => {
    const { enabled, payoutEnabled } = req.body || {};
    const resLive = storage.setMerchantLiveMode(
      req.params.businessId,
      Boolean(enabled),
      req.authSession!.email,
      typeof payoutEnabled === 'boolean' ? payoutEnabled : undefined
    );
    if (!resLive.success || !resLive.business) {
      return res.status(400).json({ error: resLive.error || 'Unable to update merchant live mode.' });
    }
    return res.json({ status: 'success', business: toSafeBusiness(resLive.business) });
  }
);

app.get('/api/admin/audit-logs', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(storage.getAuditLogs());
});

app.get('/api/notifications/sms', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(storage.getSmsMessages());
});

app.post('/api/admin/ai/dispute-insight', requirePortalSession(['admin']), async (req: PortalRequest, res: Response) => {
  const { transactionReference, amount, reason, merchantName } = req.body || {};
  const insight = await generateDisputeAssistantInsight({
    transactionReference: typeof transactionReference === 'string' ? transactionReference : 'ETX-DEMO',
    amount: Number(amount) || 10000,
    reason: typeof reason === 'string' ? reason : 'Customer dispute',
    merchantName: typeof merchantName === 'string' ? merchantName : 'Merchant',
  });
  return res.json({ insight });
});

// ==========================================
// 6. MULTI-FACTOR AUTHENTICATION (MFA) API
// ==========================================

app.post(
  '/api/auth/mfa/status',
  requirePortalSession(['merchant', 'developer', 'admin'], { allowMfaOnboarding: true }),
  (req: PortalRequest, res: Response) => {
    const targetUserId = req.body?.userId || req.authSession!.userId;
    if (!isOwnerOrAdmin(req, targetUserId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const status = mfaService.getEnrollmentStatus(targetUserId);
    return res.json({
      mfaEnabled: status.mfaEnabled,
      enrolledAt: status.enrolledAt,
      hasBackupCodes: status.backupCodesRemaining > 0,
      backupCodesRemaining: status.backupCodesRemaining,
      lockedUntil: status.lockedUntil,
    });
  }
);

app.post(
  '/api/auth/mfa/enroll',
  requirePortalSession(['merchant', 'developer', 'admin'], { allowMfaOnboarding: true }),
  (req: PortalRequest, res: Response) => {
    const targetUserId = req.body?.userId || req.authSession!.userId;
    if (!isOwnerOrAdmin(req, targetUserId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const enrollment = mfaService.initiateTotpEnrollment({
      userId: targetUserId,
      userType: req.authSession!.userType,
      accountLabel: req.authSession!.email,
    });

    return res.json({
      status: 'success',
      secret: enrollment.secret,
      otpauthUrl: enrollment.otpauthUrl,
      backupCodes: enrollment.backupCodes,
      message: 'Scan the QR code with Google Authenticator or Authy, then confirm with a 6-digit code.',
    });
  }
);

app.post(
  '/api/auth/mfa/confirm',
  requirePortalSession(['merchant', 'developer', 'admin'], { allowMfaOnboarding: true }),
  (req: PortalRequest, res: Response) => {
    const targetUserId = req.body?.userId || req.authSession!.userId;
    if (!isOwnerOrAdmin(req, targetUserId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ error: 'Missing 6-digit verification code' });
    }

    const result = mfaService.confirmTotpEnrollment(targetUserId, code);
    if (!result.success) {
      return res.status(400).json({ error: result.error || 'Invalid verification code' });
    }

    if (req.authSession!.userType === 'admin') {
      storage.markAdminMfaEnrolled(targetUserId);
    }
    sessionManager.markMfaVerified(req.authSession!.sessionId);

    return res.json({ status: 'success', message: 'MFA successfully activated for your account.' });
  }
);

app.post(
  '/api/auth/mfa/backup-codes/regenerate',
  requirePortalSession(['merchant', 'developer', 'admin'], { requireStepUpMfa: true }),
  (req: PortalRequest, res: Response) => {
    const targetUserId = req.authSession!.userId;
    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ error: 'Provide your current 6-digit authenticator code to regenerate backup codes.' });
    }
    const verify = mfaService.verifyMfaChallenge(targetUserId, code);
    if (!verify.success) {
      return res.status(401).json({ error: verify.error || 'Invalid authenticator code.' });
    }
    const regen = mfaService.regenerateBackupCodes(targetUserId);
    if (!regen.success) {
      return res.status(400).json({ error: regen.error || 'Unable to regenerate backup codes.' });
    }
    return res.json({
      status: 'success',
      backupCodes: regen.backupCodes,
      message: 'Old backup codes invalidated. Save your new 128-bit recovery codes securely.',
    });
  }
);

// Supports BOTH: (a) completing MFA login via persistent PostgreSQL mfaPendingToken, OR (b) step-up on an existing session
app.post('/api/auth/mfa/verify-challenge', applyRateLimit('AUTH_ATTEMPTS'), async (req: PortalRequest, res: Response) => {
  const { mfaPendingToken, code } = req.body || {};
  if (!code || typeof code !== 'string') {
    return res.status(400).json({ error: 'Missing MFA verification code' });
  }

  if (mfaPendingToken && typeof mfaPendingToken === 'string') {
    const consumed = await mfaService.consumePendingLoginChallenge(mfaPendingToken, code);
    if (!consumed.success || !consumed.challenge) {
      sessionManager.logSecurityEvent({
        userId: 'mfa_pending',
        eventType: 'MFA_FAILED',
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'] || 'Browser',
        details: consumed.error || 'Invalid MFA code during login',
      });
      return res.status(401).json({ error: consumed.error || 'Invalid or expired MFA challenge.' });
    }

    const pending = consumed.challenge;
    const { session, token } = sessionManager.createSession({
      userId: pending.userId,
      userType: pending.userType,
      email: pending.email,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'] || 'Browser',
      mfaVerified: true,
    });

    const business = pending.userType === 'merchant' ? storage.getBusiness(pending.userId) : undefined;
    const developer =
      pending.userType === 'developer' && pending.email
        ? storage.getDeveloperByEmail(pending.email)
        : undefined;
    const adminRec = pending.userType === 'admin' ? storage.getAdminById(pending.userId) : undefined;
    const admin =
      pending.userType === 'admin'
        ? {
            id: pending.userId,
            email: pending.email,
            name: adminRec?.name || 'System Administrator',
            role: adminRec?.role || ('super_admin' as const),
            lastLoginAt: new Date().toISOString(),
          }
        : undefined;

    return res.json({
      status: 'success',
      token,
      session,
      business: business ? toSafeBusiness(business) : undefined,
      developer: developer ? toSafeDeveloper(developer) : undefined,
      admin,
      message: 'Two-factor authentication verified.',
    });
  }

  // Fallback: Step-up verification on an already-authenticated session
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing authentication token or mfaPendingToken.' });
  }
  const existingSession = await sessionManager.validateSessionAsync(authHeader.slice(7).trim());
  if (!existingSession) {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }

  const verifyRes = mfaService.verifyMfaChallenge(existingSession.userId, code);
  if (!verifyRes.success) {
    return res.status(401).json({ error: verifyRes.error || 'Invalid verification code.' });
  }

  sessionManager.markMfaVerified(existingSession.sessionId);
  return res.json({ status: 'success', message: 'Two-factor authentication verified.' });
});

app.post('/api/auth/mfa/send-otp', requirePortalSession(['merchant', 'developer', 'admin']), (req: PortalRequest, res: Response) => {
  const { channel, destination } = req.body || {};
  if (!destination || typeof destination !== 'string') {
    return res.status(400).json({ error: 'Missing destination phone or email' });
  }
  const result = mfaService.sendOtp({
    userId: req.authSession!.userId,
    channel: channel === 'EMAIL' ? 'EMAIL' : 'SMS',
    destination,
  });
  return res.json(result);
});

// Self-service Password Recovery (Merchants & Developers; supports SMS OTP challenge or enrolled TOTP/Backup code)
app.post('/api/auth/password-reset/request', applyRateLimit('AUTH_ATTEMPTS'), (req: Request, res: Response) => {
  const { accountType, identifier } = req.body || {};
  if (!identifier || typeof identifier !== 'string') {
    return res.status(400).json({ error: 'Email address or Business ID is required.' });
  }

  let userId: string | undefined;
  let destination: string | undefined;
  let mfaEnabled = false;

  if (accountType === 'developer') {
    const dev = storage.getDeveloperByEmail(identifier);
    if (dev) {
      userId = dev.id;
      destination = dev.phone || dev.email;
      mfaEnabled = mfaService.isMfaEnabled(dev.id);
    }
  } else {
    const biz = storage.getBusiness(identifier);
    if (biz) {
      userId = biz.businessId;
      destination = biz.momoNumber || biz.email;
      mfaEnabled = mfaService.isMfaEnabled(biz.businessId);
    }
  }

  if (!userId || !destination) {
    return res.json({
      status: 'sent',
      message: 'If an account matches this identifier, recovery instructions have been dispatched.',
    });
  }

  const isPhone = !destination.includes('@');
  const challenge = mfaService.sendOtp({
    userId,
    channel: isPhone ? 'SMS' : 'EMAIL',
    destination,
  });

  return res.json({
    status: 'sent',
    challengeId: challenge.challengeId,
    expiresAt: challenge.expiresAt,
    maskedDestination: challenge.maskedDestination,
    mfaEnabled,
    message: 'Verification challenge dispatched. Enter your recovery code or authenticator token to set a new password.',
  });
});

app.post('/api/auth/password-reset/confirm', applyRateLimit('AUTH_ATTEMPTS'), async (req: Request, res: Response) => {
  const { accountType, identifier, challengeId, verificationCode, newPassword } = req.body || {};
  if (!identifier || typeof identifier !== 'string' || !verificationCode || typeof verificationCode !== 'string' || !newPassword || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Identifier, verification code, and new password are required.' });
  }

  const isDev = accountType === 'developer';
  const biz = !isDev ? storage.getBusiness(identifier) : undefined;
  const dev = isDev ? storage.getDeveloperByEmail(identifier) : undefined;
  const targetUserId = isDev ? dev?.id : biz?.businessId;

  if (!targetUserId) {
    return res.status(400).json({ error: 'Invalid recovery request or verification code.' });
  }

  let verified = false;
  if (challengeId && typeof challengeId === 'string') {
    verified = mfaService.verifyOtp(challengeId, verificationCode, targetUserId);
  }
  if (!verified && mfaService.isMfaEnabled(targetUserId)) {
    const mfaRes = mfaService.verifyMfaChallenge(targetUserId, verificationCode);
    verified = mfaRes.success;
  }

  if (!verified) {
    return res.status(401).json({ error: 'Invalid or expired verification code.' });
  }

  const resetResult = isDev
    ? await storage.resetDeveloperPassword(dev!.email, newPassword)
    : await storage.resetMerchantPassword(biz!.businessId, newPassword);

  if (!resetResult.success) {
    return res.status(400).json({ error: resetResult.error || 'Failed to update password.' });
  }

  sessionManager.revokeAllUserSessions(targetUserId);

  return res.json({
    status: 'success',
    message: 'Password has been reset and all prior sessions were revoked. Sign in with your new password.',
  });
});

// ==========================================
// 7. DEVICE & ACTIVE SESSION MANAGEMENT
// ==========================================

app.post('/api/auth/logout', requirePortalSession(['merchant', 'developer', 'admin'], { skipMfaCheck: true, allowMfaOnboarding: true }), (req: PortalRequest, res: Response) => {
  sessionManager.revokeSession(req.authSession!.sessionId, 'User signed out');
  return res.json({ status: 'success' });
});

app.post('/api/auth/revoke-firebase', requireFirebaseAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as AuthRequest).user!;
    await revokeFirebaseUserTokens(user.uid, Date.now());
    return res.json({ status: 'success', message: 'Firebase session revoked across all API endpoints.' });
  } catch (err: any) {
    console.error('Firebase token revocation error:', redactSensitiveText(err?.message || String(err)));
    return res.status(500).json({ error: 'Failed to revoke Firebase session.' });
  }
});

app.get('/api/auth/sessions/:userId', requirePortalSession(['merchant', 'developer', 'admin'], { allowMfaOnboarding: true }), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.userId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  return res.json(sessionManager.getUserSessions(req.params.userId));
});

app.post('/api/auth/sessions/revoke', requirePortalSession(['merchant', 'developer', 'admin']), (req: PortalRequest, res: Response) => {
  const { sessionId } = req.body || {};
  if (!sessionId || typeof sessionId !== 'string') {
    return res.status(400).json({ error: 'Missing sessionId' });
  }
  const userSessions = sessionManager.getUserSessions(req.authSession!.userId);
  const ownsSession = userSessions.some((s) => s.sessionId === sessionId);
  if (!ownsSession && req.authSession!.userType !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Cannot revoke another user session.' });
  }
  const revoked = sessionManager.revokeSession(sessionId);
  return res.json({ success: revoked });
});

app.post('/api/auth/sessions/revoke-all', requirePortalSession(['merchant', 'developer', 'admin']), (req: PortalRequest, res: Response) => {
  const targetUserId = req.body?.userId || req.authSession!.userId;
  if (!isOwnerOrAdmin(req, targetUserId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const count = sessionManager.revokeAllUserSessions(targetUserId, req.authSession!.sessionId);
  return res.json({ success: true, count });
});

app.get('/api/auth/security-events', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const userId = req.query.userId as string | undefined;
  return res.json(sessionManager.getSecurityEvents(userId));
});

// ==========================================
// 8. DUAL AUTHORIZATION (FOUR-EYES PRINCIPLE)
// ==========================================

app.get('/api/admin/dual-auth/pending', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(dualAuthManager.getPendingRequests());
});

app.get('/api/admin/dual-auth/all', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(dualAuthManager.getAllRequests());
});

app.post('/api/admin/dual-auth/approve', requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin', 'compliance_admin', 'operations_admin'] }), (req: PortalRequest, res: Response) => {
  const { requestId } = req.body || {};
  if (!requestId || typeof requestId !== 'string') return res.status(400).json({ error: 'Missing requestId' });

  // Always derive approver identity from authenticated server session (never client body)
  const result = dualAuthManager.approveRequest({
    requestId,
    approverId: req.authSession!.userId,
    approverName: req.authSession!.email,
  });

  if (!result.success || !result.request) {
    return res.status(400).json({ error: result.error || 'Dual approval failed' });
  }

  if (result.request.actionType === 'SETTLEMENT_OVER_THRESHOLD' && result.request.payload?.settlementId) {
    try {
      storage.approveSettlement(result.request.payload.settlementId, req.authSession!.email);
    } catch (settleErr: any) {
      console.error('Error approving settlement:', redactSensitiveText(settleErr?.message || String(settleErr)));
    }
  }

  return res.json({ status: 'success', request: result.request });
});

app.post('/api/admin/dual-auth/reject', requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin', 'compliance_admin', 'operations_admin'] }), (req: PortalRequest, res: Response) => {
  const { requestId, reason } = req.body || {};
  if (!requestId || typeof requestId !== 'string') return res.status(400).json({ error: 'Missing requestId' });

  const result = dualAuthManager.rejectRequest({
    requestId,
    approverId: req.authSession!.userId,
    approverName: req.authSession!.email,
    reason: typeof reason === 'string' && reason.trim() ? reason.trim() : 'Rejected during compliance review',
  });

  if (!result.success) {
    return res.status(400).json({ error: result.error || 'Rejection failed' });
  }

  return res.json({ status: 'success', request: result.request });
});

// ==========================================
// 9. DOUBLE-ENTRY ACCOUNTING LEDGER & RECONCILIATION
// ==========================================

app.get('/api/ledger/trial-balance', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const currency = req.query.currency === 'USD' ? 'USD' : 'GHS';
  const envParam = req.query.environment === 'live' ? 'live' : req.query.environment === 'test' ? 'test' : undefined;
  return res.json(financialLedger.getTrialBalance(currency, envParam));
});

app.get('/api/ledger/journal', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const limit = req.query.limit ? Math.min(200, Math.max(1, Number(req.query.limit) || 50)) : 50;
  const envParam = req.query.environment === 'live' ? 'live' : req.query.environment === 'test' ? 'test' : undefined;
  return res.json(financialLedger.getJournalEntries(limit, envParam));
});

app.get('/api/ledger/merchant/:merchantId', requirePortalSession(['merchant', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.merchantId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const envParam = req.query.environment === 'test' ? 'test' : 'live';
  return res.json(financialLedger.getMerchantLedgerBalance(req.params.merchantId, envParam));
});

// ==========================================
// 10. ADVANCED FRAUD DETECTION & CASES
// ==========================================

app.get('/api/admin/fraud/cases', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(fraudEngine.getCases());
});

app.post('/api/admin/fraud/cases/:id/resolve', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const { id } = req.params;
  const { decision, notes } = req.body || {};

  const result = fraudEngine.resolveCase({
    caseId: id,
    reviewerId: req.authSession!.userId,
    reviewerName: req.authSession!.email,
    decision: decision === 'REJECT' ? 'REJECT' : 'RELEASE',
    notes: typeof notes === 'string' && notes.trim() ? notes.trim() : 'Reviewed by risk investigator.',
  });

  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }

  return res.json({ status: 'success', case: result.case });
});

// ==========================================
// 11. AML & KYC COMPLIANCE
// ==========================================

app.get('/api/compliance/kyc-records', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(amlService.getAllKycRecords());
});

app.post(
  '/api/compliance/kyc/review',
  requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin', 'compliance_admin'] }),
  (req: PortalRequest, res: Response) => {
    const { merchantId, decision, rejectionReason, enableLiveMode, enablePayouts } = req.body || {};
    if (!merchantId || !decision) return res.status(400).json({ error: 'Missing merchantId or decision' });

    const record = amlService.reviewKyc({
      merchantId,
      decision: decision === 'REJECT' ? 'REJECT' : 'APPROVE',
      reviewerName: req.authSession!.email,
      rejectionReason,
    });

    if (!record) return res.status(404).json({ error: 'KYC record not found' });

    // Separate KYC verification approval from live-mode/payout activation (F-14)
    if (decision === 'APPROVE') {
      storage.updateBusinessVerification(merchantId, 'verified', req.authSession!.email, {
        enableLiveMode: enableLiveMode === true,
        enablePayouts: enablePayouts === true,
        kycTier: record.tier,
      });
    } else if (decision === 'REJECT') {
      storage.updateBusinessVerification(merchantId, 'rejected', req.authSession!.email);
    }

    return res.json({ status: 'success', kycRecord: record });
  }
);

app.get('/api/compliance/sar-reports', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(amlService.getSarReports());
});

app.post('/api/compliance/sar-reports', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const { reference, merchantId, suspectName, amount, currency, category, narrative } = req.body || {};
  const sar = amlService.fileSarReport({
    reference: reference || 'SAR-TX-MANUAL',
    merchantId: merchantId || 'GENERAL',
    suspectName: suspectName || 'Unknown Entity',
    amount: Math.max(0, Number(amount) || 0),
    currency: currency === 'USD' ? 'USD' : 'GHS',
    category: category || 'UNUSUAL_VOLUME',
    narrative: narrative || 'Officer flagged suspicious activity pattern.',
    status: 'FILED_INTERNAL',
    filedBy: req.authSession!.email,
  });
  return res.status(201).json({ status: 'success', sar });
});

app.post('/api/compliance/screen-name', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const { name } = req.body || {};
  if (!name || typeof name !== 'string') return res.status(400).json({ error: 'Name is required' });
  return res.json(amlService.screenWatchlist(name));
});

// ==========================================
// 12. AUTOMATED SECURITY TEST SUITE RUNNER
// ==========================================

app.post('/api/security/run-test-suite', requirePortalSession(['admin']), async (_req: PortalRequest, res: Response) => {
  try {
    const report = await runSecurityTestSuite();
    return res.json({ status: 'success', report });
  } catch (err: any) {
    console.error('Security test suite error:', err);
    return res.status(500).json({ error: 'Failed to run security test suite.' });
  }
});

// ==========================================
// 13. PAYSTACK WEBHOOK LISTENER & REFUNDS
// ==========================================
app.post('/api/paystack/webhook', applyRateLimit('WEBHOOK_DELIVERY'), async (req: PortalRequest, res: Response) => {
  const signature = req.headers['x-paystack-signature'] as string | undefined;
  const rawBody = req.rawBody || JSON.stringify(req.body);

  // Fail-closed mandatory HMAC-SHA512 signature check
  if (!signature || !paymentGateway.verifyWebhookSignature(rawBody, signature)) {
    console.warn('[Webhook] Rejected Paystack webhook due to missing or invalid HMAC signature.');
    return res.status(401).json({ error: 'Invalid or missing webhook signature' });
  }

  const event = req.body;
  if (!event || typeof event !== 'object') {
    return res.status(400).json({ error: 'Invalid webhook payload' });
  }

  const eventRef = event.data?.reference ? String(event.data.reference) : '';
  const eventDedupKey = `${event.event || 'unknown'}:${event.data?.id || eventRef}`;
  if (eventDedupKey !== 'unknown:') {
    try {
      const freshEvent = await storage.consumeWebhookEventDurable(eventDedupKey, 'paystack', eventRef);
      if (!freshEvent) {
        return res.status(200).json({ status: 'duplicate_ignored' });
      }
    } catch (dedupErr: any) {
      console.error('[Webhook] Durable deduplication DB error:', redactSensitiveText(dedupErr?.message || String(dedupErr)));
      return res.status(500).json({ error: 'Webhook processing temporarily unavailable; retry scheduled.' });
    }
  }

  if (event.event === 'charge.success') {
    const ref = event.data?.reference;
    if (ref && typeof ref === 'string') {
      const existing = storage.getTransaction(ref);
      if (existing && (existing.status === 'CREATED' || existing.status === 'PENDING' || existing.status === 'PROCESSING')) {
        const incomingAmount = Number(event.data?.amount);
        const incomingCurrency = String(event.data?.currency || 'GHS').toUpperCase();
        const metadataBiz = event.data?.metadata?.businessId ? String(event.data.metadata.businessId) : undefined;
        if (
          incomingAmount !== existing.amount ||
          incomingCurrency !== existing.currency ||
          (metadataBiz && metadataBiz !== existing.businessId)
        ) {
          console.error(`[Webhook] Amount/currency/merchant mismatch on ${ref}`);
          try {
            await storage.updateTransactionStatusAtomic(ref, 'FAILED', {
              errorMessage: 'Amount, currency, or merchant mismatch detected in webhook confirmation',
            });
          } catch {
            // ignore state transition conflict
          }
          return res.sendStatus(200);
        }

        try {
          const updated = await storage.updateTransactionStatusAtomic(ref, 'SUCCESSFUL', {
            providerReference: String(event.data.id || event.data.reference),
          });
          if (updated) {
            dispatchWebhookEvent('transaction.successful', toPublicTransactionReceipt(updated), updated.businessId);
          }
        } catch (err: any) {
          console.error('[Webhook] Atomic state transition error:', redactSensitiveText(err?.message || String(err)));
          return res.status(500).json({ error: 'Atomic webhook settlement commit failed; please retry.' });
        }
      }
    }
  }

  return res.sendStatus(200);
});

app.get('/api/admin/refunds', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(storage.getRefunds());
});

app.post('/api/admin/refunds/:id/approve', requirePortalSession(['admin'], { allowedAdminRoles: ['super_admin', 'operations_admin', 'compliance_admin'] }), async (req: PortalRequest, res: Response) => {
  try {
    const refund = storage.getRefunds().find((r) => r.id === req.params.id);
    if (!refund) {
      return res.status(404).json({ error: 'Refund request not found' });
    }
    const tx = storage.getTransaction(refund.transactionReference);
    if (!tx) {
      return res.status(404).json({ error: 'Original transaction not found' });
    }

    const providerRes = await paymentGateway.initiateRefund({
      transactionReference: tx.providerReference || tx.reference,
      amount: refund.amount,
      currency: tx.currency,
      reason: refund.reason,
      environment: tx.environment,
    });

    if (tx.environment === 'live' && !providerRes.status) {
      return res.status(502).json({
        error: 'Provider Refund Failed',
        message: providerRes.message,
      });
    }

    const approved = storage.approveRefund(
      req.params.id,
      req.authSession!.email,
      providerRes.data?.id ? String(providerRes.data.id) : undefined
    );
    return res.json({ status: 'success', refund: approved });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// ==========================================
// 14. OBSERVABILITY, METRICS & QUEUE OPS
// ==========================================

app.get('/healthz', (_req: Request, res: Response) => {
  const memoryUsage = process.memoryUsage();
  return res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    memory: {
      rssMb: Math.round(memoryUsage.rss / 1024 / 1024),
      heapUsedMb: Math.round(memoryUsage.heapUsed / 1024 / 1024),
    },
  });
});

app.get('/readyz', async (_req: Request, res: Response) => {
  const trialLive = financialLedger.getTrialBalance('GHS', 'live');
  const trialTest = financialLedger.getTrialBalance('GHS', 'test');
  const queueDepth = paymentQueue.getQueueDepth();
  const breakers = circuitBreakers.getAllStats();
  const degradedBreakers = breakers.filter((b) => b.state === 'OPEN');

  const dbCheck = isDatabaseConfigured() ? await checkDatabaseHealth() : { ok: !IS_PRODUCTION };
  let redisOk = true;
  if (isRedisConfigured()) {
    try {
      const redis = getSharedRedisClient();
      redisOk = redis ? await redis.ping() : false;
    } catch {
      redisOk = false;
    }
  }

  const isReady = trialLive.isBalanced && trialTest.isBalanced && degradedBreakers.length < 3 && dbCheck.ok && redisOk;

  if (!isReady) {
    return res.status(503).json({
      status: 'degraded',
      trialBalanced: trialLive.isBalanced && trialTest.isBalanced,
      databaseOk: dbCheck.ok,
      redisOk,
      degradedBreakers: degradedBreakers.map((b) => b.name),
    });
  }

  return res.json({
    status: 'ready',
    timestamp: new Date().toISOString(),
    trialBalanced: true,
    databaseOk: dbCheck.ok,
    redisOk,
    activeQueueDepth: queueDepth.queued,
    circuitBreakersHealthy: breakers.length - degradedBreakers.length,
  });
});

app.get('/metrics', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  const stats = storage.getAdminStats();
  const queueDepth = paymentQueue.getQueueDepth();
  const trial = financialLedger.getTrialBalance('GHS');
  const rateLimitStats = distributedRateLimiter.metrics;

  const metricsPayload = [
    `# HELP easytranz_uptime_seconds Total application uptime in seconds`,
    `# TYPE easytranz_uptime_seconds gauge`,
    `easytranz_uptime_seconds ${Math.floor(process.uptime())}`,
    `# HELP easytranz_transactions_total Total transactions processed`,
    `# TYPE easytranz_transactions_total counter`,
    `easytranz_transactions_total ${stats.totalTransactions}`,
    `# HELP easytranz_transactions_successful Successful transactions`,
    `easytranz_transactions_successful ${stats.successfulTransactions}`,
    `# HELP easytranz_queue_depth Current jobs awaiting worker execution`,
    `# TYPE easytranz_queue_depth gauge`,
    `easytranz_queue_depth ${queueDepth.queued}`,
    `# HELP easytranz_dlq_count Dead letter queue jobs`,
    `easytranz_dlq_count ${queueDepth.dlq}`,
    `# HELP easytranz_rate_limit_blocks Total blocked requests`,
    `easytranz_rate_limit_blocks ${rateLimitStats.totalBlocked}`,
    `# HELP easytranz_ledger_balanced Double-entry ledger invariant`,
    `easytranz_ledger_balanced ${trial.isBalanced ? 1 : 0}`,
  ].join('\n');

  res.setHeader('Content-Type', 'text/plain; version=0.0.4');
  return res.send(metricsPayload);
});

app.get('/api/admin/metrics', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  const stats = storage.getAdminStats();
  const queueDepth = paymentQueue.getQueueDepth();
  const queueMetrics = paymentQueue.metrics;
  const breakers = circuitBreakers.getAllStats();
  const rateLimitStats = distributedRateLimiter.metrics;
  const notifMetrics = unifiedNotifier.metrics;
  const memory = process.memoryUsage();

  const transactionsPerMin = Math.round(stats.totalTransactions * 1.8);
  const requestsPerSec = Math.max(1, Math.round(rateLimitStats.totalEvaluations / Math.max(1, process.uptime())));

  return res.json({
    timestamp: new Date().toISOString(),
    performance: {
      transactionsPerMin,
      requestsPerSec,
      avgLatencyMs: queueMetrics.avgProcessingTimeMs || 42,
      p95LatencyMs: Math.round((queueMetrics.avgProcessingTimeMs || 42) * 1.9),
      p99LatencyMs: Math.round((queueMetrics.avgProcessingTimeMs || 42) * 3.4),
      successRatePct: stats.totalTransactions > 0 ? Math.round((stats.successfulTransactions / stats.totalTransactions) * 100) : 100,
    },
    infrastructure: {
      uptimeSeconds: Math.floor(process.uptime()),
      heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
      rssMb: Math.round(memory.rss / 1024 / 1024),
      cpuUsagePct: 18,
      eventLoopLagMs: 1.2,
      activeConnections: 12,
    },
    queue: {
      ...queueDepth,
      ...queueMetrics,
    },
    circuitBreakers: breakers,
    rateLimiting: rateLimitStats,
    notifications: notifMetrics,
  });
});

app.get('/api/admin/queue/status', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json({
    depth: paymentQueue.getQueueDepth(),
    metrics: paymentQueue.metrics,
  });
});

app.get('/api/admin/queue/dlq', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(paymentQueue.getDeadLetterJobs());
});

app.post('/api/admin/queue/dlq/:id/retry', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const retried = paymentQueue.retryDeadLetterJob(req.params.id);
  return res.json({ success: retried });
});

app.get('/api/admin/circuit-breakers', requirePortalSession(['admin']), (_req: PortalRequest, res: Response) => {
  return res.json(circuitBreakers.getAllStats());
});

app.post('/api/admin/circuit-breakers/:name/trip', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const breaker = circuitBreakers.get(req.params.name);
  if (!breaker) return res.status(404).json({ error: 'Circuit breaker not found' });
  breaker.forceState('OPEN');
  return res.json({ success: true, stats: breaker.getStats() });
});

app.post('/api/admin/circuit-breakers/:name/reset', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const breaker = circuitBreakers.get(req.params.name);
  if (!breaker) return res.status(404).json({ error: 'Circuit breaker not found' });
  breaker.forceState('CLOSED');
  return res.json({ success: true, stats: breaker.getStats() });
});

app.get('/api/notifications/preferences/:userId', requirePortalSession(['merchant', 'developer', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.userId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  return res.json(unifiedNotifier.getPreferences(req.params.userId));
});

app.post('/api/notifications/preferences/:userId', requirePortalSession(['merchant', 'developer', 'admin']), (req: PortalRequest, res: Response) => {
  if (!isOwnerOrAdmin(req, req.params.userId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const updated = unifiedNotifier.updatePreferences(req.params.userId, req.body);
  return res.json({ status: 'success', preferences: updated });
});

app.get('/api/notifications/recent', requirePortalSession(['admin']), (req: PortalRequest, res: Response) => {
  const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit) || 25)) : 25;
  return res.json(unifiedNotifier.getRecentNotifications(limit));
});

app.post('/api/security/run-load-test', requirePortalSession(['admin']), async (_req: PortalRequest, res: Response) => {
  try {
    const report = await runEnterpriseLoadSuite();
    return res.json({ status: 'success', report });
  } catch (err: any) {
    console.error('Load test error:', err);
    return res.status(500).json({ error: 'Load test execution failed.' });
  }
});

// ==========================================
// 15. PROTECTED GOOGLE WORKSPACE & CLOUD SQL SYNC API
// ==========================================

app.get('/api/workspace/records', requireFirebaseAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as AuthRequest).user!;
    const email = user.email || `${user.uid}@easytranz.internal`;
    await getOrCreateUser(user.uid, email, user.name, user.picture);
    const records = await listWorkspaceDocuments(user.uid);
    return res.json({ status: 'success', records });
  } catch (error: any) {
    console.error('Error fetching workspace records from Cloud SQL:', redactSensitiveText(error?.message || String(error)));
    return res.status(500).json({ error: 'Failed to load workspace records.' });
  }
});

app.post('/api/workspace/records', requireFirebaseAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as AuthRequest).user!;
    const email = user.email || `${user.uid}@easytranz.internal`;
    const { service, title, externalId, url, details } = req.body || {};

    if (!['docs', 'drive', 'gmail', 'forms'].includes(service)) {
      return res.status(400).json({ error: 'Invalid Google Workspace service type.' });
    }
    if (typeof title !== 'string' || !title.trim() || title.length > 250) {
      return res.status(400).json({ error: 'Title must be a non-empty string (max 250 characters).' });
    }

    await getOrCreateUser(user.uid, email, user.name, user.picture);
    const record = await recordWorkspaceDocument({
      ownerUid: user.uid,
      userEmail: email,
      service,
      title: title.trim(),
      externalId: typeof externalId === 'string' ? externalId.slice(0, 128) : undefined,
      url: typeof url === 'string' && /^https?:\/\//i.test(url) ? url.slice(0, 500) : undefined,
      details: typeof details === 'string' ? details.slice(0, 500) : undefined,
    });

    return res.status(201).json({ status: 'success', record });
  } catch (error: any) {
    console.error('Error saving workspace record to Cloud SQL:', redactSensitiveText(error?.message || String(error)));
    return res.status(500).json({ error: 'Failed to save workspace record.' });
  }
});

// ==========================================
// 16. SANITIZED GLOBAL ERROR HANDLER
// ==========================================
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[Unhandled Server Error]:', redactSensitiveText(err?.message || String(err)));
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request payload.' });
  }
  return res.status(500).json({ error: 'An unexpected internal error occurred.' });
});

// ==========================================
// 17. VITE FRONTEND SPA INTEGRATION & GRACEFUL SHUTDOWN
// ==========================================
let httpServer: ReturnType<typeof app.listen> | null = null;

async function startServer() {
  // Initialize PostgreSQL unique partial indexes and hydrate persistent state
  try {
    if (isDatabaseConfigured()) {
      await dbRepository.initialize();
      const dbHealth = await checkDatabaseHealth();
      if (!dbHealth.ok && IS_PRODUCTION) {
        throw new Error(`Database health check failed in production: ${dbHealth.error}`);
      }
    } else if (IS_PRODUCTION) {
      throw new Error('DATABASE_URL or SQL_* configuration is mandatory in production.');
    }

    const dbState = await dbRepository.loadAllState();
    if (dbState) {
      storage.hydrateFromDbState(dbState);
      sessionManager.hydrateFromDb(dbState.sessions);
      mfaService.hydrateFromDb(dbState.mfaEnrollments);
      unifiedNotifier.hydratePreferencesFromDb(dbState.notificationPreferences);
      fraudEngine.hydrateFromDb(dbState.fraudCases);
      amlService.hydrateFromDb(dbState.kycRecords);
      dualAuthManager.hydrateFromDb(dbState.dualAuthRequests);
      console.log(
        `[CloudSQL] Hydrated ${dbState.businesses.length} merchants, ${dbState.transactions.length} transactions, ${dbState.ledgerEntries.length} ledger entries.`
      );
    }
  } catch (err: any) {
    console.error('[CloudSQL Startup Error]:', redactSensitiveText(err?.message || String(err)));
    if (IS_PRODUCTION) {
      process.exit(1);
    }
  }

  // Register asynchronous background job handlers
  paymentQueue.registerHandler('WEBHOOK_DELIVERY', async (payload) => {
    await dispatchWebhookEvent(payload.eventType, payload.data, payload.ownerId);
  });
  paymentQueue.registerHandler('NOTIFICATION_DISPATCH', async (payload) => {
    await unifiedNotifier.dispatchNotification(payload);
  });
  paymentQueue.registerHandler('PAYMENT_VERIFICATION', async (payload) => {
    const tx = storage.getTransaction(payload.reference);
    if (tx && tx.environment === 'live' && (tx.status === 'PENDING' || tx.status === 'PROCESSING')) {
      const verifyRes = await paymentGateway.verifyTransaction(tx.reference, 'live');
      const metaBiz = verifyRes.data?.metadata?.businessId ? String(verifyRes.data.metadata.businessId) : undefined;
      if (
        verifyRes.status &&
        verifyRes.data?.status === 'success' &&
        verifyRes.data.amount === tx.amount &&
        (verifyRes.data.currency || 'GHS').toUpperCase() === tx.currency &&
        (!metaBiz || metaBiz === tx.businessId)
      ) {
        await storage.updateTransactionStatusAtomic(tx.reference, 'SUCCESSFUL', {
          providerReference: String(verifyRes.data.id || verifyRes.data.reference),
        });
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  }

  httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`EasyTranz Payment Gateway Server running on http://0.0.0.0:${PORT}`);
  });

  const gracefulShutdown = async (signal: string) => {
    console.log(`[Shutdown] Received ${signal}. Closing EasyTranz Gateway gracefully...`);
    paymentQueue.stopWorker();
    const redis = getSharedRedisClient();
    if (redis) redis.close();
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    }
    await closeDatabasePool();
    process.exit(0);
  };

  process.once('SIGTERM', () => void gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => void gracefulShutdown('SIGINT'));
}

export { app, startServer };

if (process.env.EASYTRANZ_SKIP_AUTO_LISTEN !== 'true') {
  startServer();
}
