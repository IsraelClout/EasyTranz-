import crypto from 'crypto';
import { storage } from './storage.ts';
import { WebhookDelivery } from '../types/index.ts';
import { validateExternalUrlAsync } from './security/crypto-utils.ts';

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

    // SSRF Guard: validate URL protocol, IP ranges, and DNS resolution immediately before outbound fetch
    const ssrfCheck = await validateExternalUrlAsync(endpoint.url);
    if (!ssrfCheck.valid) {
      const blockedDelivery: WebhookDelivery = {
        id: crypto.randomUUID(),
        endpointId: endpoint.id,
        eventId,
        eventType,
        payload: eventBody,
        responseStatus: 0,
        responseBody: `Blocked by SSRF security policy: ${ssrfCheck.reason}`,
        attempts: 1,
        deliveredAt: new Date().toISOString(),
        signature,
      };
      storage.recordWebhookDelivery(blockedDelivery);
      continue;
    }

    // Attempt delivery asynchronously with strict timeout & manual redirect policy (prevents open-redirect SSRF)
    try {
      const response = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-easytranz-signature': `t=${timestamp},v1=${signature}`,
          'x-easytranz-timestamp': timestamp,
          'x-easytranz-event': eventType,
          'User-Agent': 'EasyTranz-Webhook-Engine/1.0',
        },
        body: payloadString,
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
      });

      const responseText = await response.text().catch(() => '');

      const delivery: WebhookDelivery = {
        id: crypto.randomUUID(),
        endpointId: endpoint.id,
        eventId,
        eventType,
        payload: eventBody,
        responseStatus: response.status,
        responseBody: responseText.slice(0, 500) || 'OK',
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
        responseBody: err?.message || 'Connection refused or timeout',
        attempts: 1,
        deliveredAt: new Date().toISOString(),
        signature,
      };

      storage.recordWebhookDelivery(delivery);
    }
  }
}
