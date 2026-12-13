# EasyTranz Ghana SMS Notification Infrastructure

## 1. Provider Integration & Standards

EasyTranz integrates with leading Ghanaian telecommunications aggregators (Hubtel, Twilio) for high-deliverability SMS dispatch across MTN, Telecel, and AT networks.

---

## 2. Phone Number Normalization (E.164 for Ghana)

All incoming customer MSISDNs are normalized into standard E.164 international format before transmission:

```typescript
// E.164 Ghana Normalizer
export function normalizeGhanaPhone(phone: string): string {
  const cleaned = phone.replace(/[^0-9+]/g, '');
  if (cleaned.startsWith('+233')) return cleaned;
  if (cleaned.startsWith('233')) return `+${cleaned}`;
  if (cleaned.startsWith('0')) return `+233${cleaned.slice(1)}`;
  if (cleaned.length === 9) return `+233${cleaned}`;
  return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
}
```

---

## 3. Approved Message Templates & Cost Controls

| Template ID | Event Category | Sample Message Copy | Cost (Pesewas) |
| :--- | :--- | :--- | :--- |
| `PAYMENT_SUCCESS_CUSTOMER` | Receipt | `EasyTranz Receipt: You paid GH₵{{amount}} to {{merchant}}. Ref: {{reference}}. Date: {{date}}.` | 4.0p |
| `PAYMENT_RECEIVED_MERCHANT` | Alert | `EasyTranz Alert: You received GH₵{{netAmount}} from {{customer}} ({{channel}}). Available Wallet: GH₵{{walletBalance}}.` | 4.0p |
| `AUTH_OTP` | Security | `Your EasyTranz security code is {{code}}. Valid for 5 minutes. Never share this code.` | 4.0p |
| `SETTLEMENT_PROCESSED` | Payout | `EasyTranz Settlement: GH₵{{amount}} has been wired to your {{destination}} ({{account}}).` | 4.0p |

---

## 4. Security & Privacy Safeguards

- **Masked Logging**: One-Time Passcodes (OTPs) and account balances are strictly masked in centralized logs (`Your code is ******`).
- **Sender ID Whitelisting**: Dispatched exclusively under the registered Bank of Ghana alphanumeric sender ID `EasyTranz`.
