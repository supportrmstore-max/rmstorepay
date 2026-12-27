import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from './lib/firebase';
import {
  DEFAULT_DEMO_STATIC_QRIS,
  convertStaticToDynamicQris,
  generateInvoiceId,
  parseQrisPayload,
} from './lib/qris';
import type {
  DashboardSection,
  DepositRecord,
  MerchantProfile,
  MutationRecord,
  PaymentChannel,
  WebhookLogRecord,
} from './types';
import { ApiDocsView } from './components/ApiDocsView';
import { ApiWebhookView } from './components/ApiWebhookView';
import { DashboardShell } from './components/DashboardShell';
import { DepositsView, type CreateDepositInput } from './components/DepositsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { MutationsView } from './components/MutationsView';
import { OverviewView } from './components/OverviewView';
import { QrisStudioView } from './components/QrisStudioView';
import { QristaView } from './components/QristaView';

function makeDocId(prefix: string): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}_${Date.now()}_${hex}`;
}

function ArusPayApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const [viewMode, setViewMode] = useState<'landing' | 'docs' | 'dashboard'>('landing');
  const [section, setSection] = useState<DashboardSection>('overview');

  const [merchant, setMerchant] = useState<MerchantProfile | null>(null);
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [mutations, setMutations] = useState<MutationRecord[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogRecord[]>([]);

  const [showCreateDeposit, setShowCreateDeposit] = useState(false);
  const [selectedDepositId, setSelectedDepositId] = useState<string | null>(null);

  const selectedDeposit = selectedDepositId
    ? deposits.find((d) => d.id === selectedDepositId) || null
    : null;

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setMerchant(null);
        setDeposits([]);
        setMutations([]);
        setWebhookLogs([]);
        setViewMode('landing');
      }
    });
    return unsubscribe;
  }, []);

  // Ensure merchant profile document exists and sync in real time
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    const merchantPath = `merchants/${uid}`;
    const merchantRef = doc(db, 'merchants', uid);

    const unsubscribe = onSnapshot(
      merchantRef,
      (snap) => {
        if (snap.exists()) {
          setMerchant(snap.data() as MerchantProfile);
        } else {
          // Initialize merchant profile once using demo static QRIS template
          const parsedDemo = parseQrisPayload(DEFAULT_DEMO_STATIC_QRIS);
          const safeBizName = (user.displayName?.trim() || 'Merchant ArusPay').slice(0, 100);
          const safeEmail = (user.email || 'merchant@aruspay.id').slice(0, 160);
          setDoc(merchantRef, {
            ownerId: uid,
            businessName: safeBizName.length >= 2 ? safeBizName : 'Merchant ArusPay',
            email: safeEmail,
            staticQrisPayload: DEFAULT_DEMO_STATIC_QRIS,
            qrisMerchantName: parsedDemo.merchantName || 'ARUSPAY DEMO STORE',
            qrisMerchantCity: parsedDemo.merchantCity || 'JAKARTA SELATAN',
            qrisNmid: parsedDemo.nmid || 'ID1026000000001',
            uniqueCodeEnabled: true,
            defaultExpiryMinutes: 15,
            balanceTotal: 0,
            paidCount: 0,
            totalPaidAmount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch((error) => {
            handleFirestoreError(error, OperationType.CREATE, merchantPath);
          });
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, merchantPath);
      }
    );

    return unsubscribe;
  }, [authReady, user]);

  // Subscribe to merchant subcollections once merchant doc exists
  useEffect(() => {
    if (!authReady || !user || !merchant) return;
    const uid = user.uid;

    const depositsPath = `merchants/${uid}/deposits`;
    const depositsQuery = query(
      collection(db, 'merchants', uid, 'deposits'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const unsubDeposits = onSnapshot(
      depositsQuery,
      (snap) => {
        const list: DepositRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DepositRecord, 'id'>),
        }));
        setDeposits(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, depositsPath)
    );

    const mutationsPath = `merchants/${uid}/mutations`;
    const mutationsQuery = query(
      collection(db, 'merchants', uid, 'mutations'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const unsubMutations = onSnapshot(
      mutationsQuery,
      (snap) => {
        const list: MutationRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MutationRecord, 'id'>),
        }));
        setMutations(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, mutationsPath)
    );

    const logsPath = `merchants/${uid}/webhookLogs`;
    const logsQuery = query(
      collection(db, 'merchants', uid, 'webhookLogs'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const list: WebhookLogRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WebhookLogRecord, 'id'>),
        }));
        setWebhookLogs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, logsPath)
    );

    return () => {
      unsubDeposits();
      unsubMutations();
      unsubLogs();
    };
  }, [authReady, user, merchant?.ownerId]);

  const handleEnterDashboard = useCallback(async () => {
    setAuthError('');
    if (user) {
      setViewMode('dashboard');
      return;
    }
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setViewMode('dashboard');
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Login Google dibatalkan. Silakan coba lagi.');
      } else {
        setAuthError('Gagal masuk dengan Google. Pastikan popup tidak diblokir browser.');
      }
    } finally {
      setAuthLoading(false);
    }
  }, [user]);

  const handleSignOut = useCallback(async () => {
    await signOut(auth);
    setViewMode('landing');
    setSection('overview');
  }, []);

  const handleCreateDeposit = useCallback(
    async (input: CreateDepositInput): Promise<DepositRecord> => {
      if (!user || !merchant) throw new Error('Akun merchant belum siap.');
      const uid = user.uid;

      // Pick a unique 3-digit code that does not collide with active pending deposits of the same base amount
      let uniqueCode = 0;
      if (input.useUniqueCode) {
        const usedTotals = new Set(
          deposits.filter((d) => d.status === 'pending').map((d) => d.totalAmount)
        );
        for (let attempt = 0; attempt < 25; attempt++) {
          const candidate = Math.floor(101 + Math.random() * 798);
          if (!usedTotals.has(input.amount + candidate)) {
            uniqueCode = candidate;
            break;
          }
        }
        if (uniqueCode === 0) uniqueCode = Math.floor(101 + Math.random() * 798);
      }

      const totalAmount = input.amount + uniqueCode;
      const invoiceId = generateInvoiceId();
      const depositId = makeDocId('dep');

      let qrisDynamicPayload: string | undefined;
      if (input.channel === 'QRIS') {
        const baseStatic = merchant.staticQrisPayload || DEFAULT_DEMO_STATIC_QRIS;
        const apiRes = await fetch('/api/v1/qris/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            staticPayload: baseStatic,
            amount: totalAmount,
            referenceId: invoiceId,
          }),
        });
        if (apiRes.ok) {
          const json = (await apiRes.json()) as { data?: { dynamicPayload?: string } };
          qrisDynamicPayload = json.data?.dynamicPayload;
        }
        if (!qrisDynamicPayload) {
          qrisDynamicPayload = convertStaticToDynamicQris(baseStatic, totalAmount, invoiceId).dynamicPayload;
        }
      }

      const expiryMinutes = Math.min(120, Math.max(5, merchant.defaultExpiryMinutes || 15));
      const expiresAt = Timestamp.fromDate(new Date(Date.now() + expiryMinutes * 60 * 1000));

      const payload: Record<string, unknown> = {
        ownerId: uid,
        invoiceId,
        customerName: input.customerName,
        channel: input.channel,
        amount: input.amount,
        uniqueCode,
        totalAmount,
        fee: 0,
        status: 'pending',
        expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (input.externalRef) payload.externalRef = input.externalRef;
      if (input.customerEmail) payload.customerEmail = input.customerEmail;
      if (input.note) payload.note = input.note;
      if (qrisDynamicPayload) payload.qrisDynamicPayload = qrisDynamicPayload;

      const path = `merchants/${uid}/deposits/${depositId}`;
      try {
        await setDoc(doc(db, 'merchants', uid, 'deposits', depositId), payload);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }

      return {
        id: depositId,
        ownerId: uid,
        invoiceId,
        externalRef: input.externalRef,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        channel: input.channel,
        amount: input.amount,
        uniqueCode,
        totalAmount,
        fee: 0,
        status: 'pending',
        qrisDynamicPayload,
        note: input.note,
        expiresAt,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      };
    },
    [user, merchant, deposits]
  );

  const dispatchWebhookAndLog = useCallback(
    async (
      event: 'deposit.paid' | 'deposit.expired' | 'webhook.test',
      targetUrl: string,
      invoiceId?: string,
      amount?: number,
      secretHint?: string
    ) => {
      if (!user) {
        throw new Error('Pengguna belum masuk.');
      }
      const res = await fetch('/api/v1/webhook/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl,
          event,
          invoiceId,
          amount,
          secretHint,
        }),
      });
      const data = (await res.json()) as {
        delivered?: boolean;
        httpStatus?: number;
        signature?: string;
        responseSummary?: string;
      };

      const logId = makeDocId('wh');
      const logPath = `merchants/${user.uid}/webhookLogs/${logId}`;
      const logPayload: Record<string, unknown> = {
        ownerId: user.uid,
        event,
        targetUrl: (targetUrl || 'sandbox://dry-run').slice(0, 500),
        httpStatus: Math.max(0, Math.min(599, Number(data.httpStatus) || 0)),
        responseSummary: String(data.responseSummary || 'Selesai').slice(0, 300),
        delivered: Boolean(data.delivered),
        createdAt: serverTimestamp(),
      };
      if (invoiceId) logPayload.invoiceId = invoiceId.slice(0, 64);

      try {
        await setDoc(doc(db, 'merchants', user.uid, 'webhookLogs', logId), logPayload);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, logPath);
      }

      return {
        delivered: Boolean(data.delivered),
        httpStatus: Number(data.httpStatus) || 0,
        signature: String(data.signature || ''),
        responseSummary: String(data.responseSummary || ''),
      };
    },
    [user]
  );

  const settleDepositAtomic = useCallback(
    async (deposit: DepositRecord, existingMutationId?: string) => {
      if (!user || !merchant) return;
      const uid = user.uid;
      const mutationId = existingMutationId || makeDocId('mut');
      const merchantRef = doc(db, 'merchants', uid);
      const depositRef = doc(db, 'merchants', uid, 'deposits', deposit.id);
      const mutationRef = doc(db, 'merchants', uid, 'mutations', mutationId);

      try {
        await runTransaction(db, async (tx) => {
          const mSnap = await tx.get(merchantRef);
          const dSnap = await tx.get(depositRef);
          if (!mSnap.exists() || !dSnap.exists()) return;
          const dData = dSnap.data() as Omit<DepositRecord, 'id'>;
          if (dData.status !== 'pending') return;
          const mData = mSnap.data() as MerchantProfile;

          tx.update(depositRef, {
            status: 'paid',
            paidAt: serverTimestamp(),
            matchedMutationId: mutationId,
            updatedAt: serverTimestamp(),
          });

          tx.update(merchantRef, {
            balanceTotal: mData.balanceTotal + dData.totalAmount,
            paidCount: mData.paidCount + 1,
            totalPaidAmount: mData.totalPaidAmount + dData.totalAmount,
            updatedAt: serverTimestamp(),
          });

          if (!existingMutationId) {
            tx.set(mutationRef, {
              ownerId: uid,
              source: dData.channel,
              direction: 'CR',
              amount: dData.totalAmount,
              description: `Pembayaran lunas ${dData.invoiceId} (${dData.customerName})`.slice(0, 200),
              matchStatus: 'matched',
              matchedDepositId: deposit.id,
              matchedInvoiceId: dData.invoiceId,
              createdAt: serverTimestamp(),
            });
          }
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `merchants/${uid}/deposits/${deposit.id}`);
      }

      // Trigger webhook delivery log asynchronously
      void dispatchWebhookAndLog(
        'deposit.paid',
        merchant.webhookUrl || '',
        deposit.invoiceId,
        deposit.totalAmount
      );
    },
    [user, merchant, dispatchWebhookAndLog]
  );

  const handleCancelOrExpire = useCallback(
    async (deposit: DepositRecord, status: 'cancelled' | 'expired') => {
      if (!user || !merchant) return;
      const path = `merchants/${user.uid}/deposits/${deposit.id}`;
      try {
        await updateDoc(doc(db, 'merchants', user.uid, 'deposits', deposit.id), {
          status,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }

      if (status === 'expired') {
        void dispatchWebhookAndLog(
          'deposit.expired',
          merchant.webhookUrl || '',
          deposit.invoiceId,
          deposit.totalAmount
        );
      }
    },
    [user, merchant, dispatchWebhookAndLog]
  );

  const handleSaveQrisConfig = useCallback(
    async (data: {
      businessName: string;
      phone: string;
      staticQrisPayload: string;
      qrisMerchantName: string;
      qrisMerchantCity: string;
      qrisNmid: string;
      uniqueCodeEnabled: boolean;
      defaultExpiryMinutes: number;
    }) => {
      if (!user) return;
      const path = `merchants/${user.uid}`;
      try {
        await updateDoc(doc(db, 'merchants', user.uid), {
          ...data,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  const handleRecordMutation = useCallback(
    async (input: { source: PaymentChannel; amount: number; description: string }) => {
      if (!user || !merchant) throw new Error('Merchant belum siap.');
      const uid = user.uid;

      // Match pending deposit by exact totalAmount (preferring same channel first)
      const matched =
        deposits.find(
          (d) =>
            d.status === 'pending' &&
            d.totalAmount === input.amount &&
            d.channel === input.source
        ) ||
        deposits.find((d) => d.status === 'pending' && d.totalAmount === input.amount);

      const mutationId = makeDocId('mut');
      const mutRef = doc(db, 'merchants', uid, 'mutations', mutationId);

      if (matched) {
        const merchantRef = doc(db, 'merchants', uid);
        const depositRef = doc(db, 'merchants', uid, 'deposits', matched.id);
        try {
          await runTransaction(db, async (tx) => {
            const mSnap = await tx.get(merchantRef);
            const dSnap = await tx.get(depositRef);
            if (!mSnap.exists() || !dSnap.exists()) return;
            const dData = dSnap.data() as Omit<DepositRecord, 'id'>;
            const mData = mSnap.data() as MerchantProfile;
            if (dData.status !== 'pending') return;

            tx.set(mutRef, {
              ownerId: uid,
              source: input.source,
              direction: 'CR',
              amount: input.amount,
              description: input.description,
              matchStatus: 'matched',
              matchedDepositId: matched.id,
              matchedInvoiceId: matched.invoiceId,
              createdAt: serverTimestamp(),
            });

            tx.update(depositRef, {
              status: 'paid',
              paidAt: serverTimestamp(),
              matchedMutationId: mutationId,
              updatedAt: serverTimestamp(),
            });

            tx.update(merchantRef, {
              balanceTotal: mData.balanceTotal + dData.totalAmount,
              paidCount: mData.paidCount + 1,
              totalPaidAmount: mData.totalPaidAmount + dData.totalAmount,
              updatedAt: serverTimestamp(),
            });
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `merchants/${uid}/mutations/${mutationId}`);
        }

        void dispatchWebhookAndLog(
          'deposit.paid',
          merchant.webhookUrl || '',
          matched.invoiceId,
          matched.totalAmount
        );
        return { matchedInvoiceId: matched.invoiceId };
      }

      try {
        await setDoc(mutRef, {
          ownerId: uid,
          source: input.source,
          direction: 'CR',
          amount: input.amount,
          description: input.description,
          matchStatus: 'unmatched',
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `merchants/${uid}/mutations/${mutationId}`);
      }
      return {};
    },
    [user, merchant, deposits, dispatchWebhookAndLog]
  );

  const handleSaveWebhookUrl = useCallback(
    async (url: string) => {
      if (!user) return;
      try {
        await updateDoc(doc(db, 'merchants', user.uid), {
          webhookUrl: url,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `merchants/${user.uid}`);
      }
    },
    [user]
  );

  const handleRotateKeys = useCallback(async () => {
    if (!user) throw new Error('Pengguna belum masuk.');
    const res = await fetch('/api/v1/keys/generate', { method: 'POST' });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: {
        apiKey: string;
        apiKeyPrefix: string;
        apiKeyHash: string;
        webhookSecret: string;
        webhookSecretPreview: string;
      };
    };
    if (!json.ok || !json.data) {
      throw new Error('Gagal menghasilkan kredensial baru.');
    }

    try {
      await updateDoc(doc(db, 'merchants', user.uid), {
        apiKeyPrefix: json.data.apiKeyPrefix,
        apiKeyHash: json.data.apiKeyHash,
        webhookSecretPreview: json.data.webhookSecretPreview,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `merchants/${user.uid}`);
    }

    return json.data;
  }, [user]);

  const handleRotateQristaToken = useCallback(async () => {
    if (!user) throw new Error('Pengguna belum masuk.');
    const res = await fetch('/api/v1/qrista/token', { method: 'POST' });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: {
        token: string;
        tokenPrefix: string;
        tokenHash: string;
      };
    };
    if (!json.ok || !json.data) {
      throw new Error('Gagal menghasilkan token Qrista baru.');
    }

    try {
      await updateDoc(doc(db, 'merchants', user.uid), {
        qristaTokenPrefix: json.data.tokenPrefix,
        qristaTokenHash: json.data.tokenHash,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `merchants/${user.uid}`);
    }

    return json.data;
  }, [user]);

  const handleSaveQristaConfig = useCallback(
    async (data: {
      qristaEnabled: boolean;
      qristaAutoMatch: boolean;
      qristaAllowedApps: string[];
    }) => {
      if (!user) return;
      try {
        await updateDoc(doc(db, 'merchants', user.uid), {
          qristaEnabled: data.qristaEnabled,
          qristaAutoMatch: data.qristaAutoMatch,
          qristaAllowedApps: data.qristaAllowedApps.slice(0, 10),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `merchants/${user.uid}`);
      }
    },
    [user]
  );

  if (viewMode === 'dashboard' && user && merchant) {
    return (
      <DashboardShell
        section={section}
        onSelectSection={setSection}
        userEmail={user.email || merchant.email}
        businessName={merchant.businessName}
        onBackToSite={() => setViewMode('landing')}
        onSignOut={() => void handleSignOut()}
      >
        {section === 'overview' && (
          <OverviewView
            merchant={merchant}
            deposits={deposits}
            mutations={mutations}
            onNavigate={setSection}
            onOpenNewDeposit={() => {
              setSection('deposits');
              setShowCreateDeposit(true);
            }}
            onSelectDeposit={(dep) => {
              setSection('deposits');
              setSelectedDepositId(dep.id);
            }}
          />
        )}

        {section === 'deposits' && (
          <DepositsView
            merchant={merchant}
            deposits={deposits}
            showCreateModal={showCreateDeposit}
            onToggleCreateModal={setShowCreateDeposit}
            selectedDeposit={selectedDeposit}
            onSelectDeposit={(dep) => setSelectedDepositId(dep ? dep.id : null)}
            onCreateDeposit={handleCreateDeposit}
            onMarkPaid={(dep) => settleDepositAtomic(dep)}
            onCancelDeposit={(dep) => handleCancelOrExpire(dep, 'cancelled')}
            onExpireDeposit={(dep) => handleCancelOrExpire(dep, 'expired')}
          />
        )}

        {section === 'qris' && (
          <QrisStudioView
            merchant={merchant}
            onSaveQrisConfig={handleSaveQrisConfig}
          />
        )}

        {section === 'mutations' && (
          <MutationsView
            deposits={deposits}
            mutations={mutations}
            onRecordMutation={handleRecordMutation}
          />
        )}

        {section === 'qrista' && (
          <QristaView
            merchant={merchant}
            deposits={deposits}
            onSaveQristaConfig={handleSaveQristaConfig}
            onRotateQristaToken={handleRotateQristaToken}
            onProcessQristaPayment={handleRecordMutation}
          />
        )}

        {section === 'api' && (
          <ApiWebhookView
            merchant={merchant}
            webhookLogs={webhookLogs}
            onSaveWebhookUrl={handleSaveWebhookUrl}
            onRotateKeys={handleRotateKeys}
            onTestWebhook={(targetUrl, secretHint) =>
              dispatchWebhookAndLog('webhook.test', targetUrl, undefined, 50127, secretHint)
            }
          />
        )}

        {section === 'docs' && <ApiDocsView embeddedInDashboard />}
      </DashboardShell>
    );
  }

  if (viewMode === 'dashboard' && user && !merchant) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-blue-800 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">Menyiapkan ruang kerja merchant...</p>
        </div>
      </div>
    );
  }

  if (viewMode === 'docs') {
    return (
      <ApiDocsView
        onBackHome={() => {
          setViewMode('landing');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onEnterDashboard={() => void handleEnterDashboard()}
      />
    );
  }

  return (
    <LandingPage
      isAuthenticated={Boolean(user)}
      authLoading={authLoading || !authReady}
      authError={authError}
      onEnterDashboard={() => void handleEnterDashboard()}
      onOpenDocs={() => {
        setViewMode('docs');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ArusPayApp />
    </ErrorBoundary>
  );
}
