# EasyTranz Regulatory Compliance & Anti-Money Laundering (AML/CFT) Specification

## 1. Applicable Regulatory Frameworks (Republic of Ghana)

EasyTranz is built to operate under the jurisdiction of the Republic of Ghana in adherence with the following statutory requirements:

1. **Payment Systems and Services Act, 2019 (Act 987)**:
   - Governs the licensing, oversight, and operational standards of Payment Service Providers (PSPs), electronic money issuers, and payment gateway infrastructure.
2. **Anti-Money Laundering Act, 2020 (Act 1044)**:
   - Mandates customer due diligence, suspicious transaction reporting, record retention, and counter-terrorist financing controls.
3. **Data Protection Act, 2012 (Act 843)**:
   - Regulates the collection, encryption, processing, and storage of personal identifiable information (PII).
4. **Anti-Money Laundering / Combating Financing of Terrorism Guidelines for Financial Institutions (Bank of Ghana & FIC)**.

---

## 2. Tiered Customer Due Diligence (CDD / KYC) Model

In compliance with the Bank of Ghana Tiered KYC Guidelines, EasyTranz enforces progressive verification thresholds:

| KYC Level | Target User | Verification Requirements | Transaction Limit | Monthly Cumulative Limit |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Basic)** | Informal merchants / Small retail | - Valid Mobile Money MSISDN<br>- Customer full legal name verified via Telco KYC | **GH₵2,000.00 / day** | **GH₵5,000.00 / month** |
| **Tier 2 (Enhanced Individual)** | Sole proprietorships / Freelancers | - Ghana Card (NIA PIN) verification<br>- Date of birth & photo match<br>- Ghana Digital Address (GPS) | **GH₵10,000.00 / day** | **GH₵50,000.00 / month** |
| **Tier 3 (Corporate Enterprise)** | Registered companies / FinTechs | - Certificate of Incorporation (Registrar General)<br>- GRA Tax Identification Number (TIN)<br>- Beneficial ownership ($\ge 10\%$ equity)<br>- Bank account verification letter | **Custom / Unlimited** (Negotiated escrow limit) | **Custom / Unlimited** |

---

## 3. Politically Exposed Persons (PEP) & Sanctions Screening

### 3.1 Watchlists Screened
All merchant owners, directors, and beneficial owners are screened prior to account approval and continuously re-screened weekly against:
- **United Nations Security Council Consolidated Sanctions List (UNSC)**.
- **Office of Foreign Assets Control (OFAC) SDN List**.
- **HM Treasury Consolidated List of Financial Sanctions Targets (UK)**.
- **European Union Financial Sanctions Database (EU)**.
- **Ghana Domestic PEP & High-Profile Public Officials Registry**.

### 3.2 PEP Categorization & Enhanced Due Diligence (EDD)
When an applicant is identified as a Politically Exposed Person:
1. Account status is set to `KYC_UNDER_REVIEW`.
2. Automatic approval is strictly blocked.
3. Senior Compliance Officer and Money Laundering Reporting Officer (MLRO) sign-off is mandatory.
4. Source of wealth and source of funds documentation must be submitted and validated.

---

## 4. Suspicious Activity Reporting (SAR / STR) to FIC Ghana

Under Act 1044, Section 30, EasyTranz is required to report suspicious transactions to the **Financial Intelligence Centre (FIC Ghana)**:

### 4.1 Reporting Triggers
- Transaction structuring (multiple payments just below GH₵10,000 dual-auth or reporting threshold).
- Unusual velocity spikes inconsistent with historical business profile.
- Rapid withdrawal or settlement immediately following large atypical inbound deposits.
- Repeated transactions from known high-risk geographies or sanctioned entities.

### 4.2 Reporting Protocol & SLA
- A Suspicious Activity Report (SAR) must be prepared and transmitted via the FIC GoAML portal within **24 hours** of reasonable suspicion.
- Strict anti-tipping-off rules apply: Merchants must **never** be informed that a SAR/STR has been filed regarding their activity.

---

## 5. Record Retention & Data Localization

- **7-Year Retention**: In accordance with Act 987, all customer identification records, ledger journals, audit logs, and transaction receipts are retained for a minimum of seven (7) years following account termination.
- **Data Sovereignty**: Master customer records, national ID numbers, and financial ledger data are housed within primary hosting facilities with cryptographic redundancy ensuring data availability to Bank of Ghana regulatory auditors upon formal request.
