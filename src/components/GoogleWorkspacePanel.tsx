import React, { useState, useEffect } from 'react';
import {
  FileText,
  HardDrive,
  Mail,
  CheckSquare,
  Sparkles,
  ExternalLink,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Send,
  Upload,
  RefreshCw,
  LogOut,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  initAuth,
  googleSignIn,
  logout,
  getAccessToken,
  authFetch,
  saveWorkspaceRecordToFirestore,
  loadWorkspaceRecordsFromFirestore,
  WorkspaceRecordItem,
} from '../lib/firebase.ts';
import {
  createPaymentStatementDoc,
  listEasyTranzDriveFiles,
  uploadReceiptToDrive,
  sendGmailReceipt,
  createMerchantFeedbackForm,
  fetchFormResponses,
  GoogleDriveFile,
} from '../lib/google-workspace.ts';

const isSafeHttpUrl = (rawUrl?: string | null): boolean => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const GoogleWorkspacePanel: React.FC<{
  businessId?: string;
  companyName?: string;
  totalVolumeGhs?: string;
  transactionCount?: number;
}> = ({
  businessId = 'ETZ-GH-8F29K7X4',
  companyName = 'Accra Fresh Mart Ltd',
  totalVolumeGhs = '0.00',
  transactionCount = 0,
}) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [activeTab, setActiveTab] = useState<'docs' | 'drive' | 'gmail' | 'forms'>('docs');

  // Status and feedback
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Destructive/mutating operation confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    actionType: 'send_email' | 'create_doc' | 'upload_drive' | 'create_form';
    payload: any;
  } | null>(null);

  // Generated resources state
  const [createdDocUrl, setCreatedDocUrl] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<GoogleDriveFile[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [createdFormUrl, setCreatedFormUrl] = useState<string | null>(null);
  const [createdFormId, setCreatedFormId] = useState<string | null>(null);
  const [formResponses, setFormResponses] = useState<any[]>([]);
  const [workspaceHistory, setWorkspaceHistory] = useState<WorkspaceRecordItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Email form state
  const [recipientEmail, setRecipientEmail] = useState('');
  const [emailSubject, setEmailSubject] = useState(`Payment Receipt: ${companyName}`);
  const [receiptAmount, setReceiptAmount] = useState('75.00');

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, t) => {
        setCurrentUser(user);
        setToken(t);
      },
      () => {
        setCurrentUser(null);
        setToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  // When user is authenticated, refresh Drive files & synced history
  useEffect(() => {
    if (token) {
      loadDriveFiles();
      loadSyncedHistory();
    }
  }, [token]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setFeedbackMsg(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setCurrentUser(result.user);
        setToken(result.accessToken);
        setFeedbackMsg({
          type: 'success',
          text: `Signed in as ${result.user.displayName || result.user.email} with Google Workspace permissions.`,
        });
      }
    } catch (err: any) {
      setFeedbackMsg({
        type: 'error',
        text: err.message || 'Google sign-in failed. Please try again.',
      });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setCurrentUser(null);
    setToken(null);
    setDriveFiles([]);
    setWorkspaceHistory([]);
    setCreatedDocUrl(null);
    setCreatedFormUrl(null);
    setCreatedFormId(null);
    setFormResponses([]);
    setConfirmDialog(null);
    setFeedbackMsg({ type: 'success', text: 'Signed out of Google Workspace and revoked active session.' });
  };

  const loadDriveFiles = async () => {
    const accessToken = await getAccessToken();
    if (!accessToken) return;
    setLoadingDrive(true);
    try {
      const files = await listEasyTranzDriveFiles(accessToken);
      setDriveFiles(files);
    } catch (err: any) {
      console.warn('Failed to list drive files:', err.message);
    } finally {
      setLoadingDrive(false);
    }
  };

  const loadSyncedHistory = async () => {
    setLoadingHistory(true);
    try {
      const firestoreRecords = await loadWorkspaceRecordsFromFirestore();
      setWorkspaceHistory(firestoreRecords);
    } catch (err: any) {
      console.warn('Firestore workspace history unavailable:', err?.message || err);
    } finally {
      setLoadingHistory(false);
    }

    try {
      const resp = await authFetch('/api/workspace/records');
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.records) && data.records.length > 0) {
          setWorkspaceHistory((prev) => {
            if (prev.length > 0) return prev;
            return data.records.map((r: any) => ({
              id: `sql-${r.id}`,
              ownerId: currentUser?.uid || '',
              userEmail: r.userEmail || '',
              service: r.service,
              title: r.title,
              resourceId: r.externalId || String(r.id),
              url: r.url || '',
            }));
          });
        }
      }
    } catch {
      // Cloud SQL sync is best-effort when running without live proxy env
    }
  };

  const persistWorkspaceActivity = async (entry: {
    service: 'docs' | 'drive' | 'gmail' | 'forms';
    title: string;
    resourceId: string;
    url: string;
    details?: string;
  }) => {
    try {
      await saveWorkspaceRecordToFirestore({
        service: entry.service,
        title: entry.title,
        resourceId: entry.resourceId,
        url: entry.url,
      });
    } catch (err: any) {
      console.warn('Firestore record save failed:', err?.message || err);
    }

    try {
      await authFetch('/api/workspace/records', {
        method: 'POST',
        body: JSON.stringify({
          service: entry.service,
          title: entry.title,
          externalId: entry.resourceId,
          url: entry.url,
          details: entry.details,
        }),
      });
    } catch {
      // Best-effort Cloud SQL audit log
    }

    loadSyncedHistory();
  };

  // User confirmed action execution
  const executeConfirmedAction = async () => {
    if (!confirmDialog) return;
    const { actionType, payload } = confirmDialog;
    setConfirmDialog(null);
    setFeedbackMsg(null);

    const accessToken = await getAccessToken();
    if (!accessToken) {
      setFeedbackMsg({ type: 'error', text: 'Google Workspace access token expired. Please sign in again.' });
      return;
    }

    try {
      if (actionType === 'create_doc') {
        setLoadingAction('Generating Google Doc...');
        const result = await createPaymentStatementDoc(accessToken, payload);
        setCreatedDocUrl(result.url);
        setFeedbackMsg({
          type: 'success',
          text: `Google Doc "${result.title}" created successfully! Click the link below to open it in Google Docs.`,
        });
        await persistWorkspaceActivity({
          service: 'docs',
          title: result.title,
          resourceId: result.documentId,
          url: result.url,
          details: `Settlement statement for ${companyName}`,
        });
      } else if (actionType === 'upload_drive') {
        setLoadingAction('Uploading to Google Drive...');
        const file = await uploadReceiptToDrive(accessToken, payload);
        setFeedbackMsg({
          type: 'success',
          text: `File "${file.name}" uploaded to Google Drive.`,
        });
        loadDriveFiles();
        await persistWorkspaceActivity({
          service: 'drive',
          title: file.name,
          resourceId: file.id,
          url: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
          details: `Uploaded audit statement for ${businessId}`,
        });
      } else if (actionType === 'send_email') {
        setLoadingAction('Sending Gmail message...');
        const sent = await sendGmailReceipt(accessToken, payload);
        setFeedbackMsg({
          type: 'success',
          text: `Payment confirmation receipt sent via Gmail to ${payload.to}!`,
        });
        setRecipientEmail('');
        await persistWorkspaceActivity({
          service: 'gmail',
          title: `Receipt to ${payload.to} (GH₵ ${payload.amountGhs})`,
          resourceId: sent.id || payload.reference,
          url: 'https://mail.google.com/mail/u/0/#sent',
          details: payload.subject,
        });
      } else if (actionType === 'create_form') {
        setLoadingAction('Creating Google Form...');
        const form = await createMerchantFeedbackForm(accessToken, payload.merchantName);
        setCreatedFormUrl(form.responderUri);
        setCreatedFormId(form.formId);
        setFeedbackMsg({
          type: 'success',
          text: `Customer Survey Google Form created! Share the responder link with your buyers.`,
        });
        await persistWorkspaceActivity({
          service: 'forms',
          title: `${payload.merchantName} Customer Feedback Form`,
          resourceId: form.formId,
          url: form.responderUri,
          details: 'Checkout experience survey form',
        });
      }
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err.message || 'Operation failed.' });
    } finally {
      setLoadingAction(null);
    }
  };

  const promptCreateDoc = () => {
    setConfirmDialog({
      title: 'Generate Official Settlement Google Doc',
      description: `This will create an official EasyTranz Payment Settlement statement document in your Google Drive and format it with your business transaction records.`,
      actionType: 'create_doc',
      payload: {
        title: `EasyTranz Settlement — ${companyName} (${new Date().toLocaleDateString()})`,
        merchantName: companyName,
        businessId,
        totalVolumeGhs,
        transactionCount,
        statementDate: new Date().toLocaleDateString(),
      },
    });
  };

  const promptUploadDrive = () => {
    setConfirmDialog({
      title: 'Save Financial Statement to Google Drive',
      description: `Upload a verified audit statement text file for "${companyName}" directly into your personal or corporate Google Drive storage.`,
      actionType: 'upload_drive',
      payload: {
        filename: `EasyTranz_Statement_${businessId}_${Date.now()}.txt`,
        content: `EASYTRANZ FINANCIAL STATEMENT\nMerchant: ${companyName} (${businessId})\nDate: ${new Date().toISOString()}\nStatus: SETTLED & VERIFIED\nVolume: GH₵ ${totalVolumeGhs}\nTransactions: ${transactionCount}\nLedger: INVARIANT BALANCED`,
      },
    });
  };

  const promptSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientEmail) return;

    setConfirmDialog({
      title: 'Send Payment Receipt via Gmail',
      description: `Are you sure you want to dispatch a branded EasyTranz digital receipt to "${recipientEmail}" for GH₵ ${receiptAmount}? This will send an actual email from your Gmail account.`,
      actionType: 'send_email',
      payload: {
        to: recipientEmail,
        subject: emailSubject,
        merchantName: companyName,
        amountGhs: receiptAmount,
        reference: `ETX-${Date.now().toString().slice(-8)}`,
        date: new Date().toLocaleString(),
      },
    });
  };

  const promptCreateForm = () => {
    setConfirmDialog({
      title: 'Create Google Form Customer Survey',
      description: `This will create a new Google Form in your Google account with tailored questions for mobile money checkout experience and network feedback.`,
      actionType: 'create_form',
      payload: { merchantName: companyName },
    });
  };

  const handleFetchResponses = async () => {
    if (!createdFormId) return;
    const accessToken = await getAccessToken();
    if (!accessToken) return;
    try {
      setLoadingAction('Fetching responses...');
      const responses = await fetchFormResponses(accessToken, createdFormId);
      setFormResponses(responses);
    } catch (e: any) {
      setFeedbackMsg({ type: 'error', text: e.message || 'Failed to fetch form responses' });
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Card */}
      <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Google Workspace Integration Hub
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200/50">
                Docs · Drive (App Files) · Gmail Send · Forms · Least-Privilege
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Generate official settlement documents, backup statements to Drive, send customer receipts via Gmail, and gather survey insights.
            </p>
          </div>
        </div>

        {/* Auth status & official Google button */}
        <div>
          {currentUser ? (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 text-xs">
                {currentUser.photoURL ? (
                  <img
                    src={currentUser.photoURL}
                    alt={currentUser.displayName || 'Google User'}
                    className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600">
                    <UserIcon className="w-4 h-4" />
                  </div>
                )}
                <div>
                  <p className="font-bold text-slate-900 dark:text-white leading-tight">
                    {currentUser.displayName || 'Authenticated User'}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate max-w-[170px]">{currentUser.email}</p>
                </div>
              </div>
              <button
                onClick={handleLogout}
                className="p-2 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title="Disconnect Google Workspace"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={handleLogin}
              disabled={isLoggingIn}
              className="inline-flex items-center gap-3 px-5 py-2.5 rounded-full text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 shadow-sm transition-all disabled:opacity-50"
            >
              {isLoggingIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  <span>Connecting Google Account...</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span>Connect Google Workspace</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {feedbackMsg && (
        <div
          className={`p-4 rounded-2xl text-xs flex items-center justify-between gap-3 animate-slideDown ${
            feedbackMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40'
              : 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-900/40'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
            )}
            <span>{feedbackMsg.text}</span>
          </div>
          <button
            onClick={() => setFeedbackMsg(null)}
            className="text-[11px] underline opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'docs', label: 'Google Docs', icon: FileText },
          { id: 'drive', label: 'Google Drive', icon: HardDrive },
          { id: 'gmail', label: 'Gmail', icon: Mail },
          { id: 'forms', label: 'Google Forms', icon: CheckSquare },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2 text-xs font-bold rounded-full flex items-center gap-2 transition-all ${
                isActive
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {!currentUser ? (
        <div className="p-8 text-center bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl space-y-3">
          <ShieldCheck className="w-10 h-10 text-blue-500 mx-auto" />
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            Authentication Required
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Please connect your Google Account above to view, generate, and synchronize your Google Docs, Drive files, Gmail messages, and Forms with EasyTranz.
          </p>
          <button
            onClick={handleLogin}
            className="mt-2 px-6 py-2.5 rounded-full text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-all shadow-sm"
          >
            Sign in with Google
          </button>
        </div>
      ) : (
        <div>
          {/* TAB 1: GOOGLE DOCS */}
          {activeTab === 'docs' && (
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <span>Google Docs: Financial Settlement Generator</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Generates a formal, audit-ready financial statement document directly in your Google Docs.
                  </p>
                </div>

                <button
                  onClick={promptCreateDoc}
                  disabled={!!loadingAction}
                  className="px-5 py-2 text-xs font-bold rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-2 transition-all self-start sm:self-auto disabled:opacity-50 shadow-sm"
                >
                  {loadingAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>Generate Document</span>
                </button>
              </div>

              {createdDocUrl && isSafeHttpUrl(createdDocUrl) && (
                <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/40 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs text-blue-900 dark:text-blue-200">
                    <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
                    <span>Your Google Doc has been compiled and saved to your Google Drive!</span>
                  </div>
                  <a
                    href={createdDocUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <span>Open in Docs</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              <div className="p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl space-y-2 text-xs font-mono">
                <p className="font-bold text-slate-700 dark:text-slate-300">Document Template Specification:</p>
                <ul className="list-disc list-inside space-y-1 text-slate-500 text-[11px]">
                  <li>Header: EasyTranz Financial Settlement Statement (Bank of Ghana Guidelines)</li>
                  <li>Merchant Profile: {companyName} ({businessId})</li>
                  <li>Audited Totals: Volume (GH₵ {totalVolumeGhs}), Transactions ({transactionCount} recorded)</li>
                  <li>Invariants: Double-entry ledger reconciliation certification</li>
                </ul>
              </div>
            </div>
          )}

          {/* TAB 2: GOOGLE DRIVE */}
          {activeTab === 'drive' && (
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-emerald-600" />
                    <span>Google Drive: Receipt & Statement Storage</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Manage and synchronize EasyTranz payment statements and digital receipts in Google Drive.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={loadDriveFiles}
                    disabled={loadingDrive}
                    className="p-2 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
                    title="Refresh Drive files"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingDrive ? 'animate-spin' : ''}`} />
                  </button>

                  <button
                    onClick={promptUploadDrive}
                    disabled={!!loadingAction}
                    className="px-4 py-2 text-xs font-bold rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-2 transition-all disabled:opacity-50 shadow-sm"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Statement to Drive</span>
                  </button>
                </div>
              </div>

              {loadingDrive ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-600" />
                  <span>Loading EasyTranz files from Google Drive...</span>
                </div>
              ) : driveFiles.length === 0 ? (
                <div className="p-8 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 space-y-2">
                  <HardDrive className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="font-semibold text-slate-700 dark:text-slate-300">No EasyTranz files found in Google Drive</p>
                  <p className="text-[11px]">Click &quot;Upload Statement to Drive&quot; or generate a Google Doc above to populate files.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto pr-1">
                  {driveFiles.map((file) => (
                    <div key={file.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5 truncate flex-1">
                        <p className="font-bold text-slate-900 dark:text-white truncate">{file.name}</p>
                        <p className="text-[10px] text-slate-400 font-mono">
                          ID: {file.id} · {file.mimeType}
                        </p>
                      </div>
                      {isSafeHttpUrl(file.webViewLink) && (
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 text-xs font-semibold flex items-center gap-1 shrink-0"
                        >
                          <span>View</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: GMAIL */}
          {activeTab === 'gmail' && (
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl space-y-5">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Mail className="w-4 h-4 text-red-500" />
                  <span>Gmail: Send Branded Payment Confirmation Receipts</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Dispatch official HTML payment receipts and invoices directly from your connected Gmail address.
                </p>
              </div>

              <form onSubmit={promptSendEmail} className="space-y-4 max-w-lg">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Customer / Recipient Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full px-4 py-2.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Receipt Amount (GH₵)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={receiptAmount}
                      onChange={(e) => setReceiptAmount(e.target.value)}
                      className="w-full px-4 py-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Email Subject
                    </label>
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      className="w-full px-4 py-2.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!!loadingAction}
                  className="px-6 py-2.5 text-xs font-bold rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center gap-2 transition-all shadow-sm disabled:opacity-50"
                >
                  {loadingAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>Review & Dispatch Receipt</span>
                </button>
              </form>
            </div>
          )}

          {/* TAB 4: GOOGLE FORMS */}
          {activeTab === 'forms' && (
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <CheckSquare className="w-4 h-4 text-purple-600" />
                    <span>Google Forms: Customer Checkout Experience Survey</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Create feedback forms to evaluate checkout speed, telco network performance, and customer satisfaction.
                  </p>
                </div>

                <button
                  onClick={promptCreateForm}
                  disabled={!!loadingAction}
                  className="px-5 py-2 text-xs font-bold rounded-full bg-purple-600 hover:bg-purple-700 text-white flex items-center gap-2 transition-all self-start sm:self-auto disabled:opacity-50 shadow-sm"
                >
                  {loadingAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>Create Survey Form</span>
                </button>
              </div>

              {createdFormUrl && isSafeHttpUrl(createdFormUrl) && (
                <div className="p-4 rounded-2xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs text-purple-900 dark:text-purple-200 font-bold">
                      <CheckCircle2 className="w-4 h-4 text-purple-600" />
                      <span>Form Created Successfully!</span>
                    </div>
                    <a
                      href={createdFormUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-1.5 rounded-full bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <span>Open Form</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-purple-800 dark:text-purple-300">
                    Share this link with your customers to collect checkout satisfaction ratings:
                    <br />
                    <code className="text-purple-900 dark:text-purple-200 font-mono text-[10px] select-all">
                      {createdFormUrl}
                    </code>
                  </p>

                  <div className="pt-2 flex items-center gap-3">
                    <button
                      onClick={handleFetchResponses}
                      disabled={!!loadingAction}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 flex items-center gap-1.5 hover:bg-purple-50 transition-colors"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingAction ? 'animate-spin' : ''}`} />
                      <span>Check Responses ({formResponses.length})</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Synced Workspace Activity Feed (Firestore + Cloud SQL) */}
          <div className="mt-6 p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                  Synced Workspace Activity
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Documents, Drive backups, Gmail receipts, and Forms persisted to your account.
                </p>
              </div>
              <button
                onClick={loadSyncedHistory}
                disabled={loadingHistory}
                className="px-3 py-1.5 rounded-full text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3 h-3 ${loadingHistory ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {workspaceHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No synced Workspace items yet. Generate a Doc, upload to Drive, send a Gmail receipt, or create a Form above.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto pr-1">
                {workspaceHistory.map((item, idx) => (
                  <div key={item.id || `${item.resourceId}-${idx}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {item.service}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white truncate">{item.title}</span>
                      </div>
                      <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">{item.resourceId}</p>
                    </div>
                    {isSafeHttpUrl(item.url) && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 text-xs font-semibold flex items-center gap-1 shrink-0"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mandatory User Confirmation Dialog for Mutating Operations */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {confirmDialog.title}
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {confirmDialog.description}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 text-[11px] text-slate-600 dark:text-slate-300 border border-slate-100 dark:border-slate-800">
              <span className="font-semibold">Explicit User Permission:</span> EasyTranz will only access or modify data with your direct permission.
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-xs font-semibold rounded-full text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className="px-5 py-2 text-xs font-bold rounded-full bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:opacity-90 transition-opacity shadow-sm"
              >
                Confirm & Proceed
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
