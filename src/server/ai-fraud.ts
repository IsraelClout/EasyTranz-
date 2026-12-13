import { GoogleGenAI, Type } from '@google/genai';
import { Transaction } from '../types/index.ts';

interface RiskEvaluationResult {
  riskScore: number; // 0.00 to 1.00
  recommendation: 'APPROVE' | 'FLAG' | 'BLOCK';
  confidence: number;
  reasons: string[];
  suggestedAction: string;
}

let aiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  if (!aiClient && process.env.GEMINI_API_KEY) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

export async function evaluateTransactionRisk(
  transaction: Partial<Transaction>,
  context?: {
    recentTransactionsFromSamePhone?: number;
    merchantDailyVolume?: number;
    ipAddress?: string;
  }
): Promise<RiskEvaluationResult> {
  const ai = getAiClient();

  if (ai) {
    try {
      const prompt = `Analyze this Ghanaian fintech transaction for fraud, velocity abuse, and financial risk:
Merchant: ${transaction.companyName || 'Unknown'} (Category: ${transaction.businessId || 'General Retail'})
Amount: ${(Number(transaction.amount || 0) / 100).toFixed(2)} ${transaction.currency || 'GHS'}
Payment Channel: ${transaction.channel || 'Mobile Money'}
Customer Phone: ${transaction.customerPhone || 'Not provided'}
Customer Email: ${transaction.customerEmail || 'Not provided'}
Context: ${context?.recentTransactionsFromSamePhone || 0} recent transactions from this phone in last 24h.

Provide a strict, professional risk assessment score between 0.0 (safe) and 1.0 (fraudulent/high-risk), a recommendation (APPROVE, FLAG, or BLOCK), a confidence score (0.0 to 1.0), specific risk indicators/reasons, and a recommended operational action.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
        config: {
          systemInstruction:
            'You are an expert Chief Risk Officer and fraud detection algorithm for EasyTranz, a licensed Ghanaian payment gateway. Be objective, thorough, and protect against mobile money SIM swap and card fraud.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              riskScore: { type: Type.NUMBER, description: 'Risk score from 0.0 to 1.0' },
              recommendation: {
                type: Type.STRING,
                description: 'One of APPROVE, FLAG, BLOCK',
              },
              confidence: { type: Type.NUMBER, description: 'Confidence between 0.0 and 1.0' },
              reasons: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Bullet points explaining risk factors',
              },
              suggestedAction: { type: Type.STRING, description: 'Action for gateway or merchant' },
            },
            required: ['riskScore', 'recommendation', 'confidence', 'reasons', 'suggestedAction'],
          },
        },
      });

      const text = response.text;
      if (text) {
        const parsed = JSON.parse(text);
        return {
          riskScore: Math.min(1, Math.max(0, Number(parsed.riskScore) || 0.1)),
          recommendation: ['APPROVE', 'FLAG', 'BLOCK'].includes(parsed.recommendation)
            ? parsed.recommendation
            : 'APPROVE',
          confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || 0.9)),
          reasons: Array.isArray(parsed.reasons) ? parsed.reasons : ['Standard risk pattern'],
          suggestedAction: parsed.suggestedAction || 'Proceed with standard authorization',
        };
      }
    } catch (err) {
      console.warn('Gemini risk scoring call failed or timed out, applying heuristic model:', err);
    }
  }

  // Heuristic rule-based fallback model
  const amountGHS = Number(transaction.amount || 0) / 100;
  const recentVelocity = context?.recentTransactionsFromSamePhone || 0;
  let score = 0.05;
  const reasons: string[] = [];

  if (amountGHS > 5000) {
    score += 0.35;
    reasons.push(`High monetary value (> 5,000.00 GHS) exceeds typical retail threshold.`);
  } else if (amountGHS > 1000) {
    score += 0.15;
    reasons.push('Elevated basket size requires secondary confirmation.');
  } else {
    reasons.push('Standard retail basket value within safe velocity limits.');
  }

  if (recentVelocity > 5) {
    score += 0.45;
    reasons.push(`High transaction velocity: ${recentVelocity} transactions in past 24 hours.`);
  }

  if (transaction.customerPhone && !transaction.customerPhone.startsWith('024') && !transaction.customerPhone.startsWith('054') && !transaction.customerPhone.startsWith('055') && !transaction.customerPhone.startsWith('059') && !transaction.customerPhone.startsWith('050') && !transaction.customerPhone.startsWith('020') && !transaction.customerPhone.startsWith('027') && !transaction.customerPhone.startsWith('026')) {
    score += 0.2;
    reasons.push('Phone number prefix unrecognized for major Ghanaian mobile networks.');
  } else {
    reasons.push('Valid Ghanaian network subscriber MSISDN detected.');
  }

  const normalizedScore = Math.min(0.99, Math.max(0.02, score));
  const recommendation = normalizedScore > 0.65 ? 'BLOCK' : normalizedScore > 0.35 ? 'FLAG' : 'APPROVE';

  return {
    riskScore: Number(normalizedScore.toFixed(2)),
    recommendation,
    confidence: 0.92,
    reasons,
    suggestedAction:
      recommendation === 'APPROVE'
        ? 'Instant USSD/Card Authorization permitted'
        : recommendation === 'FLAG'
        ? 'Manual verification or biometric OTP prompt recommended'
        : 'Reject transaction due to severe velocity or anomaly breach',
  };
}

export async function generateDisputeAssistantInsight(dispute: {
  transactionReference: string;
  amount: number;
  reason: string;
  merchantName: string;
}): Promise<string> {
  const ai = getAiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `A customer filed a refund/dispute for transaction ${dispute.transactionReference} against ${dispute.merchantName}.
Amount: ${(dispute.amount / 100).toFixed(2)} GHS.
Customer Claim: "${dispute.reason}".
Provide a concise 2-sentence guidance note for the EasyTranz compliance officer on whether to approve, request proof of delivery, or reject.`,
        config: {
          systemInstruction: 'You are a Ghanaian banking compliance and electronic payment ombudsman specialist.',
        },
      });
      return response.text || 'Review merchant delivery records and customer proof of purchase prior to processing refund.';
    } catch (e) {
      console.warn('Gemini dispute insight failed:', e);
    }
  }

  return 'Verify customer delivery confirmation and merchant inventory logs before releasing settlement funds.';
}
