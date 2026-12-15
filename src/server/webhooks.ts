import crypto from 'crypto';
import http from 'http';
import https from 'https';
import { storage } from './storage.ts';
import { WebhookDelivery } from '../types/index.ts';
import { resolveExternalUrlSafely, redactSensitiveText } from './security/crypto-utils.ts';

const MAX_RESPONSE_BYTES = 16 * 1024;
const WEBHOOK_TIMEOUT_MS = 8000;

export async function dispatchPinnedWebhookRequest(params: {
  url: URL;
  resolvedIp: string;
  family: 4 | 6;
  payloadString: string;
  headers: Record<string, string>;
}): Promise<{ status: number; body: string }> {
  const { url, resolvedIp, family, payloadString, headers } = params;
  const isHttps = url.protocol === 'https:';
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');

  const pinnedLookup = (_hostname: string, _opts: any, cb: any) => {
    cb(null, resolvedIp, family);
  };

  return new Promise((resolve, reject) => {
    const reqOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname,
      port,
      path: `${url.pathname}${url.search}`,
      method: 'POST',
      headers: {
        ...headers,
        Host: url.host,
        'Content-Length': String(Buffer.byteLength(payloadString, 'utf8')),
      },
      lookup: pinnedLookup as any,
      timeout: WEBHOOK_TIMEOUT_MS,
      ...(isHttps ? { servername: hostname, rejectUnauthorized: true } : {}),
    };

    const transport = isHttps ? https : http;
    const req = transport.request(reqOptions, (res) => {
      const status = res.statusCode || 0;
      // Reject HTTP redirects explicitly so open redirects cannot bypass SSRF checks
      if (status >= 300 && status < 400) {
        res.resume();
        resolve({ status, body: 'Blocked: HTTP redirects are disallowed for webhook targets.' });
        return;
      }

      const chunks: Buffer[] = [];
      let received = 0;
      res.on('data', (chunk: Buffer) => {
        if (received < MAX_RESPONSE_BYTES) {
          const remaining = MAX_RESPONSE_BYTES - received;
          chunks.push(chunk.subarray(0, remaining));
        }
        received += chunk.length;
      });
      res.on('end', () => {
        const rawText = Buffer.concat(chunks).toString('utf8');
        resolve({
          status,
          body: redactSensitiveText(rawText).slice(0, 500) || 'OK',
        });
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('Webhook request timed out'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.write(payloadString);
    req.end();
  });
}

export async function dispatchWebhookEvent(
  eventType: string,
  payload: any,
  ownerId?: string
) {
  const endpoints = storage.getWebhookEndpoints(ownerId).filter((ep) => ep.status === 'active');
  if (endpoints.length === 0) return;

  const eventId = `evt_${crypto.randomBytes(12).toString('hex')}`;
  const timestamp = new Date().toISOString();

  const eventBody = {
    id: eventId,
    event: eventType,
    createdAt: timestamp,
    data: payload,
  };

  const payloadString = JSON.stringify(eventBody);

  for (const endpoint of endpoints) {
    if (!endpoint.events.includes(eventType) && !endpoint.events.includes('*')) {
      continue;
    }

    const signaturePayload = `${timestamp}.${payloadString}`;
    const signature = crypto
      .createHmac('sha256', endpoint.secret)
      .update(signaturePayload)
      .digest('hex');

    // SSRF Guard: validate & resolve URL immediately before pinned-IP outbound request (F-06)
    const ssrfCheck = await resolveExternalUrlSafely(endpoint.url);
    if (!ssrfCheck.valid || !ssrfCheck.parsed || !ssrfCheck.resolvedIp || !ssrfCheck.family) {
      const blockedDelivery: WebhookDelivery = {
        id: crypto.randomUUID(),
        endpointId: endpoint.id,
        eventId,
        eventType,
        payload: eventBody,
        responseStatus: 0,
        responseBody: `Blocked by SSRF security policy: ${ssrfCheck.reason || 'Unsafe target'}`,
        attempts: 1,
        deliveredAt: new Date().toISOString(),
        signature,
      };
      storage.recordWebhookDelivery(blockedDelivery);
      continue;
    }

    try {
      const result = await dispatchPinnedWebhookRequest({
        url: ssrfCheck.parsed,
        resolvedIp: ssrfCheck.resolvedIp,
        family: ssrfCheck.family,
        payloadString,
        headers: {
          'Content-Type': 'application/json',
          'x-easytranz-signature': `t=${timestamp},v1=${signature}`,
          'x-easytranz-timestamp': timestamp,
          'x-easytranz-event': eventType,
          'User-Agent': 'EasyTranz-Webhook-Engine/1.0',
        },
      });

      const delivery: WebhookDelivery = {
        id: crypto.randomUUID(),
        endpointId: endpoint.id,
        eventId,
        eventType,
        payload: eventBody,
        responseStatus: result.status,
        responseBody: result.body,
        attempts: 1,
        deliveredAt: new Date().toISOString(),
        signature,
      };

      storage.recordWebhookDelivery(delivery);
    } catch (err: any) {
      const delivery: WebhookDelivery = {
        id: crypto.randomUUID(),
        endpointId: endpoint.id,
        eventId,
        eventType,
        payload: eventBody,
        responseStatus: 0,
        responseBody: redactSensitiveText(err?.message || 'Connection refused or timeout').slice(0, 500),
        attempts: 1,
        deliveredAt: new Date().toISOString(),
        signature,
      };

      storage.recordWebhookDelivery(delivery);
    }
  }
}
