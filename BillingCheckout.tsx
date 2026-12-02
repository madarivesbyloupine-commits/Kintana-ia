import React, { useCallback, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  CreditCard,
  Download,
  HelpCircle,
  Info,
  Loader2,
  Lock,
  PhoneCall,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  XCircle,
  Zap,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ADMIN_EMAIL,
  ADMIN_MVOLA_NUMBER,
  AI_ENGINE_TIERS,
  FREE_CHAT_QUOTA_PER_12H,
  FREE_CHAT_WINDOW_MS,
  formatChatResetCountdown,
  getAIEngineTier,
  type AIEngineTier,
  type DevicePermissions,
  type MerchantPaymentSettings,
  type MobileMoneyPaymentRequest,
  type PaymentMethodId,
  type PaymentProviderStatus,
  type PayoutConfig,
  type PayoutRecord,
  type PlanTierId,
  type ServerLogEntry,
  type SubscriptionPlan,
  type UserAccountProfile,
} from '../types/studio';

interface BillingCheckoutProps {
  currentPlanName: string;
  credits: number;
  initialTab?: 'upgrade' | 'revenues';
  isAdmin: boolean;
  firebaseUser: FirebaseUser | null;
  defaultSenderPhone?: string;
  devicePermissions: DevicePermissions;
  onUpdateDevicePermissions: (next: DevicePermissions) => void;
  onOpenAuth: () => void;
  onSubscriptionActivated: (planName: string, addedCredits: number) => void;
}

const PLANS: SubscriptionPlan[] = [
  {
    id: 'discovery',
    name: 'Découverte',
    audience: 'Pour démarrer en illimité avec Gemini 4',
    priceMGA: 10000,
    priceEUR: 2,
    creditsPerMonth: 100,
    features: [
      'IA Avancée Gemini 4 Hydrogen (Puissance 3/5)',
      'Discussions Chat IA illimitées (sans limite de 12 h)',
      'Mémoire augmentée à 20 messages de contexte',
      '100 crédits Vidéo & Création Sites/Apps',
      'Domaine privé personnalisé débloqué (.mg, .com, .fr)',
    ],
  },
  {
    id: 'starter',
    name: 'Essentiel',
    audience: 'Pour freelances & étudiants',
    priceMGA: 25000,
    priceEUR: 5,
    creditsPerMonth: 300,
    features: [
      'IA Turbo Pro Gemini 4 (Puissance 4/5 · Raisonnement Medium)',
      'Mémoire étendue à 30 messages de contexte',
      'Discussions illimitées avec les 3 personas (ChatGPT, Claude & Grok)',
      '300 crédits Vidéo & Création Sites/Apps',
      'Domaine privé + Export vidéo WebM & ZIP',
    ],
  },
  {
    id: 'pro',
    name: 'Créateur Pro',
    audience: 'Pour créateurs & développeurs',
    priceMGA: 75000,
    priceEUR: 15,
    creditsPerMonth: 1500,
    features: [
      'IA Raisonnement Élite (Puissance 5/5 · Deep Thinking High)',
      'Mémoire profonde de 50 messages de contexte',
      'Architecture de code avancée & priorité de calcul',
      '1 500 crédits Vidéo & Création Sites/Apps',
      'Génération de scènes vidéo jusqu’à 20 secondes',
    ],
  },
  {
    id: 'studio',
    name: 'Studio Équipe',
    audience: 'Pour agences & entreprises',
    priceMGA: 195000,
    priceEUR: 39,
    creditsPerMonth: 5000,
    features: [
      'IA Ultra Studio Entreprise (Puissance Max 5/5 · Contexte 60 messages)',
      'Débit et allocation de calcul maximale pour l\'équipe',
      'Création de sites et vidéo ultra-prioritaire',
      '5 000 crédits Vidéo & Création Sites/Apps',
      'Support prioritaire & export multi-projets',
    ],
  },
];

const MOBILE_PAYMENT_METHODS: Array<{
  id: 'mvola' | 'airtel_money' | 'orange_money';
  label: string;
  sublabel: string;
  ussdCode: string;
  accentClass: string;
}> = [
  {
    id: 'mvola',
    label: 'MVola',
    sublabel: 'Yas / Telma (034 · 038)',
    ussdCode: '#111*1*2#',
    accentClass:
      'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  },
  {
    id: 'airtel_money',
    label: 'Airtel Money',
    sublabel: 'Airtel Madagascar (033)',
    ussdCode: '*400#',
    accentClass:
      'border-rose-500 bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200',
  },
  {
    id: 'orange_money',
    label: 'Orange Money',
    sublabel: 'Orange Madagascar (032 · 037)',
    ussdCode: '#144#',
    accentClass:
      'border-orange-500 bg-orange-50 text-orange-900 dark:bg-orange-950/40 dark:text-orange-200',
  },
];

const PAYMENT_FAQ: Array<{ question: string; answer: string }> = [
  {
    question: 'Comment fonctionne le paiement réel par MVola, Airtel Money ou Orange Money ?',
    answer:
      'Choisissez votre forfait Premium, sélectionnez votre opérateur (MVola, Airtel Money ou Orange Money), puis effectuez le transfert réel du montant exact en Ariary vers le numéro officiel affiché. Saisissez ensuite votre numéro d’envoi et la référence SMS reçue de l’opérateur pour soumettre votre paiement.',
  },
  {
    question: 'Où va l’argent des abonnements Premium ?',
    answer:
      'Tous les paiements MVola, Airtel Money et Orange Money sont envoyés directement sur les comptes marchands configurés par l’administrateur Kintana AI (MVola 038 28 304 94 par défaut) et constituent nos revenus directs.',
  },
  {
    question: 'Quand mon forfait Premium et mes discussions illimitées sont-ils activés ?',
    answer:
      'Dès que l’administrateur vérifie la réception de votre transfert Mobile Money via la référence SMS et clique sur « Valider », votre compte passe automatiquement en Premium en temps réel avec discussions illimitées, crédits et domaine privé débloqués.',
  },
  {
    question: 'Quels préfixes téléphoniques sont acceptés pour chaque opérateur ?',
    answer:
      'Le formulaire vérifie automatiquement les 10 chiffres malgaches : 034 ou 038 pour MVola, 033 pour Airtel Money, et 032 ou 037 pour Orange Money.',
  },
];

function formatPhoneDisplay(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (clean.length === 10) {
    return `${clean.slice(0, 3)} ${clean.slice(3, 5)} ${clean.slice(5, 8)} ${clean.slice(8)}`;
  }
  return digits;
}

export const BillingCheckout: React.FC<BillingCheckoutProps> = ({
  currentPlanName,
  credits,
  initialTab = 'upgrade',
  isAdmin,
  firebaseUser,
  defaultSenderPhone,
  devicePermissions,
  onUpdateDevicePermissions,
  onOpenAuth,
  onSubscriptionActivated,
}) => {
  const [activeTab, setActiveTab] = useState<'upgrade' | 'revenues'>(
    initialTab === 'revenues' && !isAdmin ? 'upgrade' : initialTab
  );
  const [adminSubTab, setAdminSubTab] = useState<'payments' | 'users' | 'offers' | 'logs'>(
    'payments'
  );
  const [currency, setCurrency] = useState<'MGA' | 'EUR'>('MGA');
  const [plans, setPlans] = useState<SubscriptionPlan[]>(PLANS);
  const [providerStatus, setProviderStatus] = useState<PaymentProviderStatus>({
    mvolaApiConnected: false,
    airtelApiConnected: false,
    orangeApiConnected: false,
    mode: 'manual_verification',
  });
  const [selectedPlanId, setSelectedPlanId] = useState<PlanTierId>('discovery');
  const [method, setMethod] = useState<'mvola' | 'airtel_money' | 'orange_money'>('mvola');
  const [showPhoneDialConsent, setShowPhoneDialConsent] = useState(false);

  // Merchant numbers (public receiving numbers)
  const [merchants, setMerchants] = useState<MerchantPaymentSettings>({
    adminEmail: ADMIN_EMAIL,
    holderName: 'Asa En Ligne',
    mvolaNumber: ADMIN_MVOLA_NUMBER,
    airtelNumber: '',
    orangeNumber: '',
  });

  // Buyer Mobile Money form states
  const [phone, setPhone] = useState(defaultSenderPhone ?? '');
  const [operatorRef, setOperatorRef] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [latestRequest, setLatestRequest] = useState<MobileMoneyPaymentRequest | null>(null);

  // Payment requests from Firestore (buyer's own requests OR all requests for Admin)
  const [paymentRequests, setPaymentRequests] = useState<MobileMoneyPaymentRequest[]>([]);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Admin: validating / rejecting / merchant numbers config / withdrawals / users / offers / logs
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);
  const [adminActionMsg, setAdminActionMsg] = useState<string | null>(null);
  const [adminActionErr, setAdminActionErr] = useState<string | null>(null);
  const [adminUsers, setAdminUsers] = useState<UserAccountProfile[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [editingUserUid, setEditingUserUid] = useState<string | null>(null);
  const [editUserPlanId, setEditUserPlanId] = useState<'free' | PlanTierId>('free');
  const [editUserCredits, setEditUserCredits] = useState<number>(25);
  const [savingUserUid, setSavingUserUid] = useState<string | null>(null);
  const [serverLogs, setServerLogs] = useState<ServerLogEntry[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [publishedSitesCount, setPublishedSitesCount] = useState<number>(1);
  const [offerDrafts, setOfferDrafts] = useState<Record<string, SubscriptionPlan>>({});
  const [savingOfferId, setSavingOfferId] = useState<string | null>(null);

  const [editHolderName, setEditHolderName] = useState('Asa En Ligne');
  const [editMvolaNumber, setEditMvolaNumber] = useState(ADMIN_MVOLA_NUMBER);
  const [editAirtelNumber, setEditAirtelNumber] = useState('');
  const [editOrangeNumber, setEditOrangeNumber] = useState('');
  const [isSavingMerchants, setIsSavingMerchants] = useState(false);

  const [payoutConfig, setPayoutConfig] = useState<PayoutConfig | null>(null);
  const [payoutHistory, setPayoutHistory] = useState<PayoutRecord[]>([]);
  const [payoutMethod, setPayoutMethod] = useState<PaymentMethodId>('mvola');
  const [payoutDestination, setPayoutDestination] = useState(ADMIN_MVOLA_NUMBER);
  const [payoutHolder, setPayoutHolder] = useState(`Admin Kintana AI (${ADMIN_EMAIL})`);
  const [payoutFeedback, setPayoutFeedback] = useState<string | null>(null);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [isSavingPayout, setIsSavingPayout] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab === 'revenues' && !isAdmin ? 'upgrade' : initialTab);
  }, [initialTab, isAdmin]);

  useEffect(() => {
    if (defaultSenderPhone && !phone) {
      setPhone(defaultSenderPhone);
    }
  }, [defaultSenderPhone, phone]);

  // Load official receiving Mobile Money numbers from Firestore (or fallback API)
  useEffect(() => {
    let active = true;
    const loadMerchants = async () => {
      try {
        const snap = await getDoc(doc(db, 'paymentSettings', 'merchants'));
        if (active && snap.exists()) {
          const rawData = snap.data() as MerchantPaymentSettings;
          const legacyClean = (rawData.mvolaNumber || '').replace(/\D/g, '');
          const data: MerchantPaymentSettings =
            legacyClean === '0383830494'
              ? { ...rawData, mvolaNumber: ADMIN_MVOLA_NUMBER }
              : rawData;
          setMerchants(data);
          setEditHolderName(data.holderName || 'Asa En Ligne');
          setEditMvolaNumber(data.mvolaNumber || ADMIN_MVOLA_NUMBER);
          setEditAirtelNumber(data.airtelNumber || '');
          setEditOrangeNumber(data.orangeNumber || '');
          if (legacyClean === '0383830494' && isAdmin && firebaseUser) {
            void setDoc(
              doc(db, 'paymentSettings', 'merchants'),
              { mvolaNumber: ADMIN_MVOLA_NUMBER, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
          }
          return;
        }
      } catch {
        // Fallback to server API
      }

      try {
        const res = await fetch('/api/payments/merchants');
        if (res.ok && active) {
          const data = (await res.json()) as { merchants?: MerchantPaymentSettings };
          if (data.merchants) {
            setMerchants(data.merchants);
            setEditHolderName(data.merchants.holderName || 'Asa En Ligne');
            setEditMvolaNumber(data.merchants.mvolaNumber || ADMIN_MVOLA_NUMBER);
            setEditAirtelNumber(data.merchants.airtelNumber || '');
            setEditOrangeNumber(data.merchants.orangeNumber || '');
          }
        }
      } catch {
        // Keep defaults
      }
    };
    void loadMerchants();
    return () => {
      active = false;
    };
  }, [isAdmin, firebaseUser]);

  // Listen to Firestore paymentRequests in real-time (filtered by buyerUid for regular users, all for admin)
  useEffect(() => {
    if (!firebaseUser) {
      setPaymentRequests([]);
      return;
    }

    const colRef = collection(db, 'paymentRequests');
    const q = isAdmin
      ? query(colRef)
      : query(colRef, where('buyerUid', '==', firebaseUser.uid));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: MobileMoneyPaymentRequest[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const createdTs = d.createdAt as { toMillis?: () => number } | undefined;
          return {
            id: String(d.id ?? docSnap.id),
            reference: String(d.reference ?? ''),
            buyerUid: String(d.buyerUid ?? ''),
            buyerName: String(d.buyerName ?? 'Utilisateur'),
            buyerEmail: typeof d.buyerEmail === 'string' ? d.buyerEmail : undefined,
            planId: (d.planId as PlanTierId) ?? 'discovery',
            planName: String(d.planName ?? 'Découverte'),
            creditsToAdd: Number(d.creditsToAdd ?? 100),
            method:
              d.method === 'airtel_money' || d.method === 'orange_money' ? d.method : 'mvola',
            methodLabel: String(d.methodLabel ?? 'MVola'),
            senderPhone: String(d.senderPhone ?? ''),
            merchantNumber: String(d.merchantNumber ?? ADMIN_MVOLA_NUMBER),
            operatorRef: String(d.operatorRef ?? ''),
            amountMGA: Number(d.amountMGA ?? 10000),
            amountEUR: Number(d.amountEUR ?? 2),
            status:
              d.status === 'valide' || d.status === 'refuse' ? d.status : 'en_attente',
            adminNote: typeof d.adminNote === 'string' ? d.adminNote : undefined,
            createdAtMs: createdTs?.toMillis ? createdTs.toMillis() : Date.now(),
          };
        });
        list.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setPaymentRequests(list);
        setLatestRequest((prev) => {
          if (!prev) return list[0] ?? null;
          return list.find((item) => item.id === prev.id) ?? list[0] ?? prev;
        });
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'paymentRequests');
        } catch {
          // Ignore snapshot error cleanly
        }
      }
    );

    return () => unsubscribe();
  }, [firebaseUser, isAdmin]);

  // Load dynamic offers & provider status from backend + Firestore
  useEffect(() => {
    let active = true;
    const loadPlans = async () => {
      try {
        const res = await fetch('/api/payments/plans');
        if (res.ok && active) {
          const data = (await res.json()) as {
            plans?: SubscriptionPlan[];
            providerStatus?: PaymentProviderStatus;
          };
          if (Array.isArray(data.plans) && data.plans.length > 0) {
            setPlans(data.plans);
            const draftMap: Record<string, SubscriptionPlan> = {};
            for (const p of data.plans) draftMap[p.id] = p;
            setOfferDrafts(draftMap);
          }
          if (data.providerStatus) {
            setProviderStatus(data.providerStatus);
          }
        }
      } catch {
        // Keep defaults
      }
    };
    void loadPlans();

    const unsubOffers = onSnapshot(
      collection(db, 'subscriptionOffers'),
      (snap) => {
        if (!active || snap.empty) return;
        const remoteById = new Map<string, SubscriptionPlan>();
        for (const d of snap.docs) {
          const raw = d.data() as Partial<SubscriptionPlan>;
          if (raw.id && raw.name && typeof raw.priceMGA === 'number') {
            remoteById.set(raw.id, {
              id: raw.id,
              name: raw.name,
              audience: raw.audience || '',
              priceMGA: raw.priceMGA,
              priceEUR: typeof raw.priceEUR === 'number' ? raw.priceEUR : raw.priceMGA / 5000,
              creditsPerMonth: Number(raw.creditsPerMonth) || 100,
              features: Array.isArray(raw.features) ? raw.features : [],
            });
          }
        }
        if (remoteById.size > 0) {
          setPlans((prev) => {
            const merged = prev.map((p) => remoteById.get(p.id) ?? p);
            const draftMap: Record<string, SubscriptionPlan> = {};
            for (const p of merged) draftMap[p.id] = p;
            setOfferDrafts(draftMap);
            return merged;
          });
        }
      },
      () => {
        // Optional Firestore sync
      }
    );

    return () => {
      active = false;
      unsubOffers();
    };
  }, []);

  // Load admin payout config, users list, overview, and server logs
  const loadServerLogs = useCallback(async () => {
    if (!isAdmin || !firebaseUser) return;
    setIsLoadingLogs(true);
    try {
      const token = await firebaseUser.getIdToken();
      const [logsRes, overviewRes] = await Promise.all([
        fetch('/api/admin/logs', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/admin/overview', { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (logsRes.ok) {
        const logsData = (await logsRes.json()) as { logs?: ServerLogEntry[] };
        if (Array.isArray(logsData.logs)) setServerLogs(logsData.logs);
      }
      if (overviewRes.ok) {
        const ovData = (await overviewRes.json()) as { publishedSitesCount?: number };
        if (typeof ovData.publishedSitesCount === 'number') {
          setPublishedSitesCount(ovData.publishedSitesCount);
        }
      }
    } catch {
      // Ignore
    } finally {
      setIsLoadingLogs(false);
    }
  }, [isAdmin, firebaseUser]);

  useEffect(() => {
    if (!isAdmin || !firebaseUser) return;
    let active = true;
    const loadPayouts = async () => {
      try {
        const token = await firebaseUser.getIdToken();
        const payRes = await fetch('/api/payments/payouts', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (payRes.ok && active) {
          const data = (await payRes.json()) as {
            config?: PayoutConfig | null;
            payouts?: PayoutRecord[];
          };
          if (data.config !== undefined) setPayoutConfig(data.config);
          if (Array.isArray(data.payouts)) setPayoutHistory(data.payouts);
        }
      } catch {
        // Ignore
      }
    };
    void loadPayouts();
    void loadServerLogs();

    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        if (!active) return;
        const usersList: UserAccountProfile[] = snap.docs.map((d) => {
          const raw = d.data() as Partial<UserAccountProfile>;
          return {
            uid: raw.uid || d.id,
            displayName: raw.displayName || 'Utilisateur',
            username: raw.username || 'utilisateur',
            role: raw.role === 'admin' ? 'admin' : 'user',
            planId: raw.planId || 'free',
            planName: raw.planName || 'Gratuit',
            credits: typeof raw.credits === 'number' ? raw.credits : 0,
            freeDiscussionsUsed:
              typeof raw.freeDiscussionsUsed === 'number' ? raw.freeDiscussionsUsed : 0,
            freeWindowStartedAtMs:
              typeof raw.freeWindowStartedAtMs === 'number' ? raw.freeWindowStartedAtMs : 0,
          };
        });
        setAdminUsers(usersList);
      },
      () => {
        // Ignore non-admin snapshot error
      }
    );

    return () => {
      active = false;
      unsubUsers();
    };
  }, [isAdmin, firebaseUser, loadServerLogs]);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) ?? plans[0];
  const selectedMethodMeta =
    MOBILE_PAYMENT_METHODS.find((m) => m.id === method) ?? MOBILE_PAYMENT_METHODS[0];

  const activeMerchantNumber =
    method === 'mvola'
      ? merchants.mvolaNumber || ADMIN_MVOLA_NUMBER
      : method === 'airtel_money'
      ? merchants.airtelNumber || merchants.mvolaNumber || ADMIN_MVOLA_NUMBER
      : merchants.orangeNumber || merchants.mvolaNumber || ADMIN_MVOLA_NUMBER;

  const hasDedicatedOperatorNumber =
    method === 'mvola'
      ? Boolean(merchants.mvolaNumber || ADMIN_MVOLA_NUMBER)
      : method === 'airtel_money'
      ? Boolean(merchants.airtelNumber)
      : Boolean(merchants.orangeNumber);

  const directUssdDial =
    method === 'mvola'
      ? `#111*1*2*${activeMerchantNumber}*${selectedPlan.priceMGA}#`
      : selectedMethodMeta.ussdCode;

  const formatAmount = (mga: number, eur: number) =>
    currency === 'MGA'
      ? `${mga.toLocaleString('fr-FR')} Ar`
      : `${eur.toFixed(2).replace('.', ',')} €`;

  const formatSecondaryAmount = (mga: number, eur: number) =>
    currency === 'MGA'
      ? `équiv. ${eur.toFixed(2).replace('.', ',')} €`
      : `équiv. ${mga.toLocaleString('fr-FR')} Ar`;

  // Compute live revenue KPIs directly from Firestore paymentRequests
  const revenueTotals = (() => {
    let grossMGA = 0;
    let pendingMGA = 0;
    let withdrawnMGA = 0;
    for (const req of paymentRequests) {
      if (req.status === 'valide') grossMGA += req.amountMGA;
      else if (req.status === 'en_attente') pendingMGA += req.amountMGA;
    }
    for (const rec of payoutHistory) {
      withdrawnMGA += rec.amountMGA;
    }
    const availableMGA = Math.max(0, grossMGA - withdrawnMGA);
    return {
      grossMGA,
      grossEUR: grossMGA / 5000,
      pendingMGA,
      pendingEUR: pendingMGA / 5000,
      withdrawnMGA,
      withdrawnEUR: withdrawnMGA / 5000,
      availableMGA,
      availableEUR: availableMGA / 5000,
    };
  })();

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(key);
      setTimeout(() => setCopiedTarget(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleSubmitMobileMoney = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!firebaseUser) {
      setErrorMsg('Connectez-vous avec votre compte Google avant de soumettre un paiement.');
      onOpenAuth();
      return;
    }

    const digits = phone.replace(/\D/g, '');
    if (digits.length !== 10) {
      setErrorMsg('Saisissez un numéro malgache valide à 10 chiffres.');
      return;
    }
    if (method === 'mvola' && !digits.startsWith('034') && !digits.startsWith('038')) {
      setErrorMsg('Un numéro MVola doit commencer par 034 ou 038.');
      return;
    }
    if (method === 'airtel_money' && !digits.startsWith('033')) {
      setErrorMsg('Un numéro Airtel Money doit commencer par 033.');
      return;
    }
    if (method === 'orange_money' && !digits.startsWith('032') && !digits.startsWith('037')) {
      setErrorMsg('Un numéro Orange Money doit commencer par 032 ou 037.');
      return;
    }

    const cleanOpRef = operatorRef.trim().slice(0, 64);
    if (cleanOpRef.length < 4) {
      setErrorMsg(
        'Indiquez la référence / ID de transaction reçue par SMS après votre transfert Mobile Money.'
      );
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      const idToken = await firebaseUser.getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers['Authorization'] = `Bearer ${idToken}`;

      const res = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          planId: selectedPlan.id,
          method,
          phone: digits,
          operatorRef: cleanOpRef,
        }),
      });

      const data = (await res.json()) as {
        transaction?: { id: string; reference: string };
        error?: string;
      };

      if (!res.ok || !data.transaction) {
        throw new Error(data.error || 'Impossible d’enregistrer le paiement.');
      }

      const reqId = data.transaction.id.replace(/[^a-zA-Z0-9_-]/g, '');
      const buyerName = (firebaseUser.displayName || 'Utilisateur Kintana').slice(0, 80);

      await setDoc(doc(db, 'paymentRequests', reqId), {
        id: reqId,
        reference: data.transaction.reference,
        buyerUid: firebaseUser.uid,
        buyerName,
        ...(firebaseUser.email ? { buyerEmail: firebaseUser.email } : {}),
        planId: selectedPlan.id,
        planName: selectedPlan.name,
        creditsToAdd: selectedPlan.creditsPerMonth,
        method,
        methodLabel: selectedMethodMeta.label,
        senderPhone: formatPhoneDisplay(digits),
        merchantNumber: formatPhoneDisplay(activeMerchantNumber),
        operatorRef: cleanOpRef,
        amountMGA: selectedPlan.priceMGA,
        amountEUR: selectedPlan.priceEUR,
        status: 'en_attente',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setPhone('');
      setOperatorRef('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erreur lors de la soumission du paiement.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdminApprovePayment = async (reqItem: MobileMoneyPaymentRequest) => {
    if (!isAdmin || !firebaseUser || processingRequestId) return;
    setProcessingRequestId(reqItem.id);
    setAdminActionMsg(null);
    setAdminActionErr(null);

    try {
      const buyerRef = doc(db, 'users', reqItem.buyerUid);
      const buyerSnap = await getDoc(buyerRef);
      if (!buyerSnap.exists()) {
        throw new Error(
          `Profil Firestore introuvable pour l’utilisateur (${reqItem.buyerName}).`
        );
      }
      const buyerData = buyerSnap.data() as { credits?: number };
      const currentCredits = typeof buyerData.credits === 'number' ? buyerData.credits : 25;
      const nextCredits = Math.min(20000, currentCredits + reqItem.creditsToAdd);

      const batch = writeBatch(db);
      batch.update(doc(db, 'paymentRequests', reqItem.id), {
        status: 'valide',
        adminNote: `Validé par ${ADMIN_EMAIL}`,
        updatedAt: serverTimestamp(),
      });
      batch.update(buyerRef, {
        planId: reqItem.planId,
        planName: reqItem.planName,
        credits: nextCredits,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      if (reqItem.buyerUid === firebaseUser.uid) {
        onSubscriptionActivated(reqItem.planName, reqItem.creditsToAdd);
      }

      setAdminActionMsg(
        `Paiement ${reqItem.reference} validé ! ${reqItem.buyerName} est maintenant sur le forfait ${reqItem.planName} (+${reqItem.creditsToAdd} crédits).`
      );
    } catch (err) {
      setAdminActionErr(
        err instanceof Error ? err.message : 'Erreur lors de la validation du paiement.'
      );
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleAdminRejectPayment = async (reqItem: MobileMoneyPaymentRequest) => {
    if (!isAdmin || !firebaseUser || processingRequestId) return;
    setProcessingRequestId(reqItem.id);
    setAdminActionMsg(null);
    setAdminActionErr(null);

    try {
      await updateDoc(doc(db, 'paymentRequests', reqItem.id), {
        status: 'refuse',
        adminNote: 'Transfert ou référence SMS non retrouvée.',
        updatedAt: serverTimestamp(),
      });
      setAdminActionMsg(`Paiement ${reqItem.reference} marqué comme refusé.`);
    } catch (err) {
      setAdminActionErr(
        err instanceof Error ? err.message : 'Erreur lors du refus de la demande.'
      );
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleSaveMerchantNumbers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !firebaseUser || isSavingMerchants) return;
    setAdminActionMsg(null);
    setAdminActionErr(null);
    setIsSavingMerchants(true);

    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch('/api/payments/merchants', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          holderName: editHolderName,
          mvolaNumber: editMvolaNumber,
          airtelNumber: editAirtelNumber,
          orangeNumber: editOrangeNumber,
        }),
      });
      const data = (await res.json()) as {
        merchants?: MerchantPaymentSettings;
        error?: string;
      };
      if (!res.ok || !data.merchants) {
        throw new Error(data.error || 'Impossible de mettre à jour les numéros marchands.');
      }

      await setDoc(doc(db, 'paymentSettings', 'merchants'), {
        adminEmail: ADMIN_EMAIL,
        holderName: data.merchants.holderName,
        mvolaNumber: data.merchants.mvolaNumber,
        ...(data.merchants.airtelNumber ? { airtelNumber: data.merchants.airtelNumber } : {}),
        ...(data.merchants.orangeNumber ? { orangeNumber: data.merchants.orangeNumber } : {}),
        updatedAt: serverTimestamp(),
      });

      setMerchants(data.merchants);
      setAdminActionMsg(
        'Numéros Mobile Money marchands mis à jour et publiés pour tous les clients.'
      );
    } catch (err) {
      setAdminActionErr(
        err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.'
      );
    } finally {
      setIsSavingMerchants(false);
    }
  };

  const handleDownloadReceipt = (reqItem: MobileMoneyPaymentRequest) => {
    const receiptText = [
      'RECU DE PAIEMENT MOBILE MONEY - KINTANA AI',
      '--------------------------------------------------',
      `Reference      : ${reqItem.reference}`,
      `Date           : ${new Date(reqItem.createdAtMs).toLocaleString('fr-FR')}`,
      `Client         : ${reqItem.buyerName}`,
      `Forfait        : ${reqItem.planName}`,
      `Operateur      : ${reqItem.methodLabel}`,
      `Numero envoi   : ${reqItem.senderPhone}`,
      `Compte recu    : ${reqItem.merchantNumber}`,
      `Ref SMS / ID   : ${reqItem.operatorRef}`,
      `Montant MGA    : ${reqItem.amountMGA.toLocaleString('fr-FR')} Ar`,
      `Montant EUR    : ${reqItem.amountEUR.toFixed(2).replace('.', ',')} EUR`,
      `Statut         : ${
        reqItem.status === 'valide'
          ? 'Valide - Premium actif'
          : reqItem.status === 'refuse'
          ? 'Refuse'
          : 'En attente de verification admin'
      }`,
      '--------------------------------------------------',
      'Taux fixe applique : 1 EUR = 5 000 Ar',
    ].join('\n');

    const blob = new Blob([receiptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `recu-${reqItem.reference.toLowerCase()}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSavePayoutConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPayout || !isAdmin || !firebaseUser) return;
    setPayoutError(null);
    setPayoutFeedback(null);
    setIsSavingPayout(true);

    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch('/api/payments/payout-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          method: payoutMethod,
          destination: payoutDestination,
          holderName: payoutHolder,
        }),
      });
      const data = (await res.json()) as { config?: PayoutConfig; error?: string };
      if (!res.ok || !data.config) {
        throw new Error(data.error || 'Impossible d’enregistrer le compte de retrait.');
      }

      try {
        await setDoc(doc(db, 'adminRevenues', 'payoutConfig'), {
          adminEmail: ADMIN_EMAIL,
          method: payoutMethod,
          destination: data.config.destinationMasked,
          holderName: data.config.holderName,
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, 'adminRevenues/payoutConfig');
      }

      setPayoutConfig(data.config);
      setPayoutFeedback('Compte administrateur enregistré.');
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : 'Erreur d’enregistrement.');
    } finally {
      setIsSavingPayout(false);
    }
  };

  const handleRecordWithdraw = async () => {
    if (isWithdrawing || !isAdmin || !firebaseUser) return;
    setPayoutError(null);
    setPayoutFeedback(null);
    setIsWithdrawing(true);

    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch('/api/payments/withdraw', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { payout?: PayoutRecord; error?: string };
      if (!res.ok || !data.payout) {
        throw new Error(data.error || 'Retrait impossible sans solde validé.');
      }
      setPayoutHistory((prev) => [data.payout!, ...prev]);
      setPayoutFeedback(
        `Sortie enregistrée : ${data.payout.reference} vers ${data.payout.destinationMasked}.`
      );
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : 'Erreur lors du retrait.');
    } finally {
      setIsWithdrawing(false);
    }
  };

  const handleSaveUserQuota = async (u: UserAccountProfile) => {
    if (!isAdmin || !firebaseUser || savingUserUid) return;
    setSavingUserUid(u.uid);
    setAdminActionErr(null);
    setAdminActionMsg(null);
    try {
      const targetPlan = plans.find((p) => p.id === editUserPlanId);
      const nextPlanName =
        editUserPlanId === 'free' ? 'Gratuit' : targetPlan?.name || 'Découverte';
      const nextCredits = Math.max(0, Math.min(20000, Math.round(editUserCredits)));
      await updateDoc(doc(db, 'users', u.uid), {
        planId: editUserPlanId,
        planName: nextPlanName,
        credits: nextCredits,
        updatedAt: serverTimestamp(),
      });
      setEditingUserUid(null);
      setAdminActionMsg(
        `Compte @${u.username} mis à jour : ${nextPlanName} (${nextCredits} crédits).`
      );
    } catch (err) {
      setAdminActionErr(
        err instanceof Error ? err.message : 'Impossible de modifier ce compte utilisateur.'
      );
    } finally {
      setSavingUserUid(null);
    }
  };

  const handleSaveOffer = async (offer: SubscriptionPlan) => {
    if (!isAdmin || !firebaseUser || savingOfferId) return;
    setSavingOfferId(offer.id);
    setAdminActionErr(null);
    setAdminActionMsg(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch('/api/admin/offers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: offer.id,
          name: offer.name,
          audience: offer.audience,
          priceMGA: offer.priceMGA,
          creditsPerMonth: offer.creditsPerMonth,
          features: offer.features,
        }),
      });
      const data = (await res.json()) as {
        offer?: SubscriptionPlan;
        offers?: SubscriptionPlan[];
        error?: string;
      };
      if (!res.ok || !data.offer) {
        throw new Error(data.error || 'Impossible de mettre à jour cette offre.');
      }

      await setDoc(doc(db, 'subscriptionOffers', data.offer.id), {
        id: data.offer.id,
        name: data.offer.name,
        audience: data.offer.audience,
        priceMGA: data.offer.priceMGA,
        priceEUR: data.offer.priceEUR,
        creditsPerMonth: data.offer.creditsPerMonth,
        features: data.offer.features,
        updatedAt: serverTimestamp(),
      });

      if (Array.isArray(data.offers)) {
        setPlans(data.offers);
      }
      setAdminActionMsg(`Offre "${data.offer.name}" enregistrée (${data.offer.priceMGA.toLocaleString('fr-FR')} Ar).`);
    } catch (err) {
      setAdminActionErr(
        err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de l’offre.'
      );
    } finally {
      setSavingOfferId(null);
    }
  };

  const pendingCount = paymentRequests.filter((r) => r.status === 'en_attente').length;
  const premiumUsersCount = adminUsers.filter((u) => u.planId !== 'free').length;

  return (
    <div className="h-full overflow-y-auto bg-[#F8FAFC] p-4 sm:p-6 lg:p-8 dark:bg-[#0B0F17]">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Header & Tab / Currency Switch */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Abonnements Premium &amp; Revenus Mobile Money
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Forfait actuel :{' '}
              <span className="font-medium text-slate-900 dark:text-white">{currentPlanName}</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{credits} crédits disponibles</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span className="tabular-nums">Taux fixe 1 € = 5 000 Ar</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setActiveTab('upgrade')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'upgrade'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <CreditCard className="h-3.5 w-3.5" />
                <span>Passer en Premium</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab('revenues')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeTab === 'revenues'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Wallet className="h-3.5 w-3.5" />
                  <span>
                    Revenus &amp; Validations {pendingCount > 0 ? `(${pendingCount})` : ''}
                  </span>
                </button>
              )}
            </div>

            <div className="flex items-center rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setCurrency('MGA')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  currency === 'MGA'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Ariary (MGA)
              </button>
              <button
                type="button"
                onClick={() => setCurrency('EUR')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  currency === 'EUR'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Euro (€)
              </button>
            </div>
          </div>
        </div>

        {activeTab === 'revenues' ? (
          !isAdmin ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#111827]">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
                <Lock className="h-6 w-6" />
              </div>
              <h2 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-white">
                Espace réservé à l’administrateur
              </h2>
              <p className="mt-2 mx-auto max-w-md text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                La validation des paiements MVola, Airtel Money, Orange Money et la consultation des
                revenus sont exclusivement réservées à{' '}
                <span className="font-mono font-semibold">{ADMIN_EMAIL}</span>.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Se connecter avec {ADMIN_EMAIL}
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Admin Verified Banner */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-300" />
                  <div className="space-y-1 text-xs leading-relaxed text-emerald-950 dark:text-emerald-200">
                    <div className="font-display text-sm font-semibold">
                      Console Revenus Administrateur · {ADMIN_EMAIL}
                    </div>
                    <p>
                      Tous les paiements clients envoyés par <strong>MVola</strong>,{' '}
                      <strong>Airtel Money</strong> ou <strong>Orange Money</strong> vers vos numéros
                      sont reçus directement sur votre téléphone et apparaissent ci-dessous pour
                      activation du forfait Premium du client.
                    </p>
                  </div>
                </div>
              </div>

              {/* 4 Admin KPIs */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1320]">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Revenus encaissés &amp; validés
                  </div>
                  <div className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                    {formatAmount(revenueTotals.grossMGA, revenueTotals.grossEUR)}
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums dark:text-slate-400">
                    {formatSecondaryAmount(revenueTotals.grossMGA, revenueTotals.grossEUR)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1320]">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    À vérifier ({pendingCount} demandes)
                  </div>
                  <div className="mt-2 font-display text-2xl font-bold text-amber-600 tabular-nums dark:text-amber-400">
                    {formatAmount(revenueTotals.pendingMGA, revenueTotals.pendingEUR)}
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums dark:text-slate-400">
                    {formatSecondaryAmount(revenueTotals.pendingMGA, revenueTotals.pendingEUR)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1320]">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Utilisateurs &amp; Abonnés
                  </div>
                  <div className="mt-2 font-display text-2xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                    {adminUsers.length} inscrits
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    {premiumUsersCount} Premium · {publishedSitesCount} sites publiés
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1320]">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Numéro MVola principal
                  </div>
                  <div className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-white">
                    {formatPhoneDisplay(merchants.mvolaNumber || ADMIN_MVOLA_NUMBER)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {merchants.holderName}
                  </div>
                </div>
              </div>

              {/* Admin 4 Sub-Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-[#0D1320]">
                {(
                  [
                    { id: 'payments', label: `Paiements & Trésorerie (${paymentRequests.length})`, icon: Wallet },
                    { id: 'users', label: `Utilisateurs (${adminUsers.length})`, icon: Users },
                    { id: 'offers', label: `Offres (${plans.length})`, icon: Sliders },
                    { id: 'logs', label: `Journaux serveur (${serverLogs.length})`, icon: Activity },
                  ] as const
                ).map((st) => {
                  const Icon = st.icon;
                  const active = adminSubTab === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setAdminSubTab(st.id);
                        if (st.id === 'logs') void loadServerLogs();
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{st.label}</span>
                    </button>
                  );
                })}
              </div>

              {adminActionErr && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                  {adminActionErr}
                </div>
              )}
              {adminActionMsg && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
                  {adminActionMsg}
                </div>
              )}

              {adminSubTab === 'users' && (
                <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0D1320]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                        Gestion des comptes utilisateurs
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Liste en temps réel depuis Firestore · Modifiez manuellement un forfait ou
                        les crédits uniquement après vérification.
                      </p>
                    </div>
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Rechercher un utilisateur…"
                      className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#060911] dark:text-white"
                    />
                  </div>

                  {adminUsers.length === 0 ? (
                    <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
                      Aucun compte utilisateur enregistré pour le moment.
                    </p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            <th className="py-2.5 pr-3 font-medium">Utilisateur</th>
                            <th className="py-2.5 pr-3 font-medium">Forfait</th>
                            <th className="py-2.5 pr-3 font-medium">Crédits</th>
                            <th className="py-2.5 pr-3 font-medium">Cycle 12h</th>
                            <th className="py-2.5 text-right font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {adminUsers
                            .filter((u) => {
                              const q = userSearch.trim().toLowerCase();
                              if (!q) return true;
                              return (
                                u.displayName.toLowerCase().includes(q) ||
                                u.username.toLowerCase().includes(q) ||
                                u.planName.toLowerCase().includes(q)
                              );
                            })
                            .map((u) => {
                              const isEditing = editingUserUid === u.uid;
                              return (
                                <tr key={u.uid}>
                                  <td className="py-3 pr-3">
                                    <div className="font-semibold text-slate-900 dark:text-white">
                                      {u.displayName}
                                    </div>
                                    <div className="font-mono text-[11px] text-slate-500">
                                      @{u.username} · {u.role}
                                    </div>
                                  </td>
                                  <td className="py-3 pr-3">
                                    {isEditing ? (
                                      <select
                                        value={editUserPlanId}
                                        onChange={(e) =>
                                          setEditUserPlanId(
                                            e.target.value as 'free' | PlanTierId
                                          )
                                        }
                                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#060911] dark:text-white"
                                      >
                                        <option value="free">Gratuit</option>
                                        {plans.map((p) => (
                                          <option key={p.id} value={p.id}>
                                            {p.name}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <span className="font-medium text-slate-800 dark:text-slate-200">
                                        {u.planName}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 pr-3 font-mono tabular-nums">
                                    {isEditing ? (
                                      <input
                                        type="number"
                                        min={0}
                                        max={20000}
                                        value={editUserCredits}
                                        onChange={(e) =>
                                          setEditUserCredits(Number(e.target.value))
                                        }
                                        className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#060911] dark:text-white"
                                      />
                                    ) : (
                                      <span>{u.credits}</span>
                                    )}
                                  </td>
                                  <td className="py-3 pr-3 font-mono text-slate-500 tabular-nums">
                                    {u.planId !== 'free'
                                      ? 'Illimité'
                                      : u.freeWindowStartedAtMs &&
                                        Date.now() - u.freeWindowStartedAtMs < FREE_CHAT_WINDOW_MS &&
                                        (u.freeDiscussionsUsed ?? 0) >= FREE_CHAT_QUOTA_PER_12H
                                      ? `Reset ${formatChatResetCountdown(
                                          FREE_CHAT_WINDOW_MS - (Date.now() - u.freeWindowStartedAtMs)
                                        )}`
                                      : 'Actif (12h)'}
                                  </td>
                                  <td className="py-3 text-right">
                                    {isEditing ? (
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={savingUserUid === u.uid}
                                          onClick={() => void handleSaveUserQuota(u)}
                                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                        >
                                          Enregistrer
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingUserUid(null)}
                                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300"
                                        >
                                          Annuler
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingUserUid(u.uid);
                                          setEditUserPlanId(u.planId);
                                          setEditUserCredits(u.credits);
                                        }}
                                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                      >
                                        Gérer
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {adminSubTab === 'offers' && (
                <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0D1320]">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Gestion des offres d’abonnement
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Ajustez les tarifs en Ariary et les crédits mensuels (taux fixe 1 € = 5 000 Ar).
                  </p>
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    {plans.map((p) => {
                      const draft = offerDrafts[p.id] ?? p;
                      return (
                        <div
                          key={p.id}
                          className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3 dark:border-slate-800 dark:bg-[#080C15]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                              ID : {p.id}
                            </span>
                            <span className="font-mono text-xs text-slate-500">
                              {(draft.priceMGA / 5000).toFixed(2).replace('.', ',')} €
                            </span>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Nom de l’offre
                              </label>
                              <input
                                type="text"
                                value={draft.name}
                                onChange={(e) =>
                                  setOfferDrafts((prev) => ({
                                    ...prev,
                                    [p.id]: { ...draft, name: e.target.value },
                                  }))
                                }
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Crédits / mois
                              </label>
                              <input
                                type="number"
                                min={10}
                                max={100000}
                                value={draft.creditsPerMonth}
                                onChange={(e) =>
                                  setOfferDrafts((prev) => ({
                                    ...prev,
                                    [p.id]: {
                                      ...draft,
                                      creditsPerMonth: Number(e.target.value),
                                    },
                                  }))
                                }
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                              />
                            </div>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Prix (Ariary MGA)
                              </label>
                              <input
                                type="number"
                                min={1000}
                                step={500}
                                value={draft.priceMGA}
                                onChange={(e) =>
                                  setOfferDrafts((prev) => ({
                                    ...prev,
                                    [p.id]: {
                                      ...draft,
                                      priceMGA: Number(e.target.value),
                                    },
                                  }))
                                }
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Cible / Description
                              </label>
                              <input
                                type="text"
                                value={draft.audience}
                                onChange={(e) =>
                                  setOfferDrafts((prev) => ({
                                    ...prev,
                                    [p.id]: { ...draft, audience: e.target.value },
                                  }))
                                }
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={savingOfferId === p.id}
                            onClick={() => void handleSaveOffer(draft)}
                            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                          >
                            {savingOfferId === p.id ? 'Enregistrement…' : 'Enregistrer cette offre'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {adminSubTab === 'logs' && (
                <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0D1320]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                        Erreurs &amp; Journaux serveur
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Historique persistant des erreurs API, validations de paiement et limites de
                        requêtes (clés secrètes toujours masquées).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadServerLogs()}
                      disabled={isLoadingLogs}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isLoadingLogs ? 'animate-spin' : ''}`} />
                      <span>Actualiser</span>
                    </button>
                  </div>

                  {serverLogs.length === 0 ? (
                    <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
                      Aucun journal enregistré pour le moment.
                    </p>
                  ) : (
                    <div className="mt-4 max-h-96 space-y-2 overflow-y-auto">
                      {serverLogs.map((log) => (
                        <div
                          key={log.id}
                          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-100 bg-[#F8FAFC] px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#080C15]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                              <span
                                className={
                                  log.level === 'error'
                                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                                    : log.level === 'warn'
                                    ? 'font-semibold text-amber-600 dark:text-amber-400'
                                    : 'font-semibold text-emerald-600 dark:text-emerald-400'
                                }
                              >
                                [{log.level.toUpperCase()} {log.statusCode}]
                              </span>
                              <span className="text-slate-600 dark:text-slate-300">
                                {log.route}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-800 dark:text-slate-200">{log.message}</p>
                          </div>
                          <span className="shrink-0 font-mono text-[10px] text-slate-400">
                            {new Date(log.timestamp).toLocaleString('fr-FR')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {adminSubTab === 'payments' && (
                <>

              {/* Incoming Real Mobile Money Payments Queue */}
              <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111827]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      Paiements Mobile Money reçus (MVola · Airtel · Orange)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Vérifiez le SMS de réception sur votre téléphone puis validez pour activer
                      automatiquement l’abonnement Premium du client.
                    </p>
                  </div>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                    {paymentRequests.length} paiements
                  </span>
                </div>

                {paymentRequests.length === 0 ? (
                  <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
                    Aucun paiement Mobile Money soumis pour le moment. Dès qu’un utilisateur règle
                    son abonnement via MVola, Airtel Money ou Orange Money, sa demande avec référence
                    SMS apparaîtra ici en temps réel.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2.5 pr-3 font-medium">Client &amp; Forfait</th>
                          <th className="py-2.5 pr-3 font-medium">Opérateur &amp; N° envoi</th>
                          <th className="py-2.5 pr-3 font-medium">Réf. SMS opérateur</th>
                          <th className="py-2.5 pr-3 text-right font-medium">Montant</th>
                          <th className="py-2.5 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {paymentRequests.map((reqItem) => {
                          const isBusy = processingRequestId === reqItem.id;
                          return (
                            <tr key={reqItem.id}>
                              <td className="py-3 pr-3">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {reqItem.buyerName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {reqItem.planName} (+{reqItem.creditsToAdd} crédits) ·{' '}
                                  <span className="font-mono">{reqItem.reference}</span>
                                </div>
                              </td>
                              <td className="py-3 pr-3 text-slate-700 dark:text-slate-300">
                                <div className="font-medium">{reqItem.methodLabel}</div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  De : {reqItem.senderPhone}
                                </div>
                              </td>
                              <td className="py-3 pr-3">
                                <span className="rounded bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                                  {reqItem.operatorRef}
                                </span>
                              </td>
                              <td className="py-3 pr-3 text-right font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                                <div>{formatAmount(reqItem.amountMGA, reqItem.amountEUR)}</div>
                                <div className="text-[10px] font-normal text-slate-400">
                                  {new Date(reqItem.createdAtMs).toLocaleDateString('fr-FR')}
                                </div>
                              </td>
                              <td className="py-3 text-right">
                                {reqItem.status === 'en_attente' ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleAdminApprovePayment(reqItem)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Check className="h-3 w-3" />
                                      )}
                                      <span>Valider</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleAdminRejectPayment(reqItem)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap dark:border-rose-900/50 dark:text-rose-300 dark:hover:bg-rose-950/30"
                                    >
                                      <XCircle className="h-3 w-3" />
                                      <span>Refuser</span>
                                    </button>
                                  </div>
                                ) : reqItem.status === 'valide' ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    <span>Validé · Actif</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                    <XCircle className="h-3.5 w-3.5" />
                                    <span>Refusé</span>
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <div className="grid gap-6 lg:grid-cols-12">
                {/* Official Receiving Merchant Numbers */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-[#111827]">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Nos numéros de réception Mobile Money
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    Ces numéros s’affichent aux clients lors du paiement Premium (MVola, Airtel
                    Money, Orange Money).
                  </p>

                  <form onSubmit={handleSaveMerchantNumbers} className="mt-4 space-y-3.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Nom du bénéficiaire affiché
                      </label>
                      <input
                        type="text"
                        required
                        value={editHolderName}
                        onChange={(e) => setEditHolderName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Numéro MVola (034 / 038) *
                      </label>
                      <input
                        type="tel"
                        required
                        value={editMvolaNumber}
                        onChange={(e) => setEditMvolaNumber(e.target.value)}
                        placeholder="0382830494"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Numéro Airtel Money (033)
                        </label>
                        <input
                          type="tel"
                          value={editAirtelNumber}
                          onChange={(e) => setEditAirtelNumber(e.target.value)}
                          placeholder="033 XX XXX XX"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Numéro Orange Money (032 / 037)
                        </label>
                        <input
                          type="tel"
                          value={editOrangeNumber}
                          onChange={(e) => setEditOrangeNumber(e.target.value)}
                          placeholder="032 XX XXX XX"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSavingMerchants}
                      className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                    >
                      {isSavingMerchants ? 'Enregistrement…' : 'Publier les numéros marchands'}
                    </button>
                  </form>
                </div>

                {/* Payout Destination & Treasury Journal */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-[#111827]">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Compte de récupération &amp; Trésorerie
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    Journal de suivi de vos retraits depuis le solde des revenus validés.
                  </p>

                  {payoutConfig && (
                    <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                      Compte configuré : <strong>{payoutConfig.holderName}</strong> ·{' '}
                      <span className="font-mono">{payoutConfig.destinationMasked}</span>
                    </div>
                  )}

                  <form onSubmit={handleSavePayoutConfig} className="mt-3 space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Canal
                        </label>
                        <select
                          value={payoutMethod}
                          onChange={(e) => setPayoutMethod(e.target.value as PaymentMethodId)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                        >
                          <option value="mvola">MVola (034 / 038)</option>
                          <option value="airtel_money">Airtel Money (033)</option>
                          <option value="orange_money">Orange Money (032 / 037)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Numéro destination
                        </label>
                        <input
                          type="text"
                          required
                          value={payoutDestination}
                          onChange={(e) => setPayoutDestination(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Titulaire
                      </label>
                      <input
                        type="text"
                        required
                        value={payoutHolder}
                        onChange={(e) => setPayoutHolder(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                      />
                    </div>

                    {payoutError && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                        {payoutError}
                      </div>
                    )}
                    {payoutFeedback && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
                        {payoutFeedback}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2.5 pt-1">
                      <button
                        type="submit"
                        disabled={isSavingPayout}
                        className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        {isSavingPayout ? 'Enregistrement…' : 'Enregistrer'}
                      </button>
                      <button
                        type="button"
                        onClick={handleRecordWithdraw}
                        disabled={isWithdrawing || revenueTotals.availableMGA <= 0}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                        <span>
                          Enregistrer écriture (
                          {formatAmount(revenueTotals.availableMGA, revenueTotals.availableEUR)})
                        </span>
                      </button>
                    </div>
                  </form>

                  {payoutHistory.length > 0 && (
                    <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Historique des écritures comptables ({payoutHistory.length})
                      </div>
                      <div className="mt-2 space-y-1.5 text-xs">
                        {payoutHistory.slice(0, 5).map((rec) => (
                          <div
                            key={rec.id}
                            className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-[#080C15]"
                          >
                            <div>
                              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                {rec.reference}
                              </span>{' '}
                              · {rec.methodLabel} ({rec.destinationMasked})
                            </div>
                            <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                              {formatAmount(rec.amountMGA, rec.amountEUR)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
                </>
              )}
            </div>
          )
        ) : (
          <>
            {/* Upgrade summary banner */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/70 px-5 py-4 dark:border-blue-900/60 dark:bg-blue-950/30">
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Offre Gratuite : cycle de 12 h avec réinitialisation auto · Premium = Discussions
                  illimitées
                </div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  Forfait actuel : <strong>{currentPlanName}</strong> ({credits} crédits). Réglez
                  votre abonnement via <strong>MVola, Airtel Money ou Orange Money</strong> pour
                  passer en illimité dès {plans[0]?.priceMGA.toLocaleString('fr-FR') ?? '10 000'} Ar ({plans[0]?.priceEUR ?? 2} €).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlanId('pro')}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
              >
                Choisir Créateur Pro (15 €)
              </button>
            </div>

            {/* Honest Mobile Money Provider API Notice */}
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0D1320] dark:text-slate-300">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
              <div className="leading-relaxed">
                {providerStatus.mode === 'manual_verification' ? (
                  <>
                    <strong>Passerelle API opérateur non connectée automatiquement :</strong>{' '}
                    les API marchandes automatiques MVola / Airtel / Orange ne sont pas encore
                    configurées sur le serveur. Effectuez un transfert Mobile Money réel vers le
                    numéro officiel ci-dessous : l’administrateur vérifie le SMS reçu et valide
                    votre forfait manuellement. <strong>Aucun crédit payant n’est jamais accordé
                    sans confirmation réelle.</strong>
                  </>
                ) : (
                  <>
                    <strong>Passerelle API Mobile Money active :</strong> connexion détectée pour{' '}
                    {[
                      providerStatus.mvolaApiConnected ? 'MVola' : '',
                      providerStatus.airtelApiConnected ? 'Airtel Money' : '',
                      providerStatus.orangeApiConnected ? 'Orange Money' : '',
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    . Toutes les vérifications restent exécutées côté serveur.
                  </>
                )}
              </div>
            </div>

            {/* AI Power Scale: Visual progression from Free to Studio */}
            <div className="rounded-xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-indigo-50/50 to-white p-5 dark:border-blue-900/50 dark:from-[#0f172a] dark:via-[#0e131f] dark:to-[#0B0F17]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm dark:bg-blue-500">
                    <Zap className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      Échelle d'Intelligence &amp; Puissance IA Kintana
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      L'IA de base est gratuite. Dès que vous montez de forfait, votre IA augmente automatiquement en intelligence, en modèle, en raisonnement et en mémoire.
                    </p>
                  </div>
                </div>
                <span className="rounded-md bg-blue-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                  Google Gemini 3.1 &amp; Gemini 4
                </span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-5">
                {(
                  [
                    {
                      id: 'free',
                      title: 'Gratuit',
                      model: 'Gemini 3.1 Flash Lite',
                      power: 1,
                      context: '10 messages',
                      badge: 'Gratuit',
                      desc: 'Questions simples & vitesse',
                    },
                    {
                      id: 'discovery',
                      title: 'Découverte',
                      model: 'Gemini 4 Flash',
                      power: 3,
                      context: '20 messages',
                      badge: '2 € (10 000 Ar)',
                      desc: 'Chat illimité & Gemini 4',
                    },
                    {
                      id: 'starter',
                      title: 'Essentiel',
                      model: 'Gemini 4 Turbo',
                      power: 4,
                      context: '30 messages',
                      badge: '5 € (25 000 Ar)',
                      desc: 'Raisonnement Medium & Code',
                    },
                    {
                      id: 'pro',
                      title: 'Créateur Pro',
                      model: 'Deep Thinking Élite',
                      power: 5,
                      context: '50 messages',
                      badge: '15 € (75 000 Ar)',
                      desc: 'Thinking High & Architecture',
                    },
                    {
                      id: 'studio',
                      title: 'Studio Équipe',
                      model: 'Max Enterprise',
                      power: 5,
                      context: '60 messages',
                      badge: '39 € (195 000 Ar)',
                      desc: 'Priorité studio & Apps/Vidéo',
                    },
                  ] as const
                ).map((tier) => {
                  const isCurrent =
                    (tier.id === 'free' && currentPlanName.toLowerCase().includes('gratuit')) ||
                    currentPlanName.toLowerCase().includes(tier.title.toLowerCase());
                  return (
                    <div
                      key={tier.id}
                      className={`rounded-lg border p-3 text-left transition-all ${
                        isCurrent
                          ? 'border-blue-500 bg-white ring-1 ring-blue-500 shadow-sm dark:bg-[#131d2e] dark:border-blue-400'
                          : 'border-slate-200/80 bg-white/70 hover:border-slate-300 dark:border-slate-800 dark:bg-[#111827]/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-xs text-slate-900 dark:text-white">
                          {tier.title}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {tier.badge}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] font-medium text-blue-600 dark:text-blue-400 truncate">
                        {tier.model}
                      </div>
                      <div className="mt-2 flex items-center gap-1" title={`Puissance ${tier.power}/5`}>
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <span
                            key={lvl}
                            className={`h-1.5 flex-1 rounded-full ${
                              lvl <= tier.power
                                ? 'bg-amber-500 dark:bg-amber-400'
                                : 'bg-slate-200 dark:bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                        <span>Mémoire : {tier.context}</span>
                        {isCurrent && (
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            Actuel
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4 Plan Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {plans.map((plan) => {
                const isSelected = plan.id === selectedPlanId;
                const engineTier = getAIEngineTier(plan.id);
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={`flex flex-col justify-between rounded-xl border p-5 text-left transition-colors ${
                      isSelected
                        ? 'border-blue-600 bg-white ring-1 ring-blue-600 dark:border-blue-500 dark:bg-[#111827] dark:ring-blue-500'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          {plan.name}
                        </span>
                        <span className="text-xs font-medium text-blue-600 tabular-nums whitespace-nowrap dark:text-blue-400">
                          {plan.creditsPerMonth.toLocaleString('fr-FR')} crédits/mois
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {plan.audience}
                      </p>

                      {/* AI Engine Power Gauge on Card */}
                      <div className="mt-3 rounded-lg border border-slate-100 bg-[#F8FAFC] p-2.5 dark:border-slate-800 dark:bg-[#0E131D]">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                            <Zap className="h-3 w-3 text-amber-500" />
                            <span>Puissance IA</span>
                          </span>
                          <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                            {engineTier.powerLevel}/5
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((lvl) => (
                            <span
                              key={lvl}
                              className={`h-1.5 flex-1 rounded-full ${
                                lvl <= engineTier.powerLevel
                                  ? 'bg-amber-500 dark:bg-amber-400'
                                  : 'bg-slate-200 dark:bg-slate-800'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="mt-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {engineTier.modelLabel} · {engineTier.contextLimit} msgs
                        </div>
                      </div>

                      <div className="mt-4">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                            {formatAmount(plan.priceMGA, plan.priceEUR)}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">/ mois</span>
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums dark:text-slate-400">
                          {formatSecondaryAmount(plan.priceMGA, plan.priceEUR)}
                        </div>
                      </div>

                      <ul className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                        {plan.features.map((feat) => (
                          <li key={feat} className="leading-relaxed">
                            {feat}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-5 text-xs font-semibold text-blue-600 dark:text-blue-400">
                      {isSelected ? 'Forfait sélectionné' : 'Sélectionner ce forfait'}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Real Mobile Money Payment Gateway + Status */}
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7 dark:border-slate-800 dark:bg-[#111827]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Paiement réel Mobile Money · {selectedPlan.name}
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Transfert direct vérifié</span>
                  </span>
                </div>

                {/* 3 Mobile Money Method Tabs */}
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {MOBILE_PAYMENT_METHODS.map((pm) => {
                    const active = method === pm.id;
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => {
                          setMethod(pm.id);
                          setErrorMsg(null);
                        }}
                        className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors ${
                          active
                            ? pm.accentClass
                            : 'border-slate-200 bg-[#F8FAFC] text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-1.5">
                          <Smartphone className="h-4 w-4" />
                          <span className="text-xs font-semibold whitespace-nowrap">{pm.label}</span>
                        </div>
                        <span className="text-[11px] opacity-80">{pm.sublabel}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Step 1: Transfer Instructions to Official Merchant Number */}
                <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/25">
                  <div className="text-xs font-semibold text-amber-950 dark:text-amber-200">
                    Étape 1 — Envoyez exactement{' '}
                    <span className="font-mono text-sm">
                      {selectedPlan.priceMGA.toLocaleString('fr-FR')} Ar
                    </span>{' '}
                    ({selectedPlan.priceEUR} €) par {selectedMethodMeta.label} :
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white px-4 py-3 dark:border-amber-800/70 dark:bg-[#0B0F17]">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Numéro officiel Kintana AI ({merchants.holderName})
                        {!hasDedicatedOperatorNumber ? ' · MVola compatible inter-réseau' : ''}
                      </div>
                      <div className="font-mono text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                        {formatPhoneDisplay(activeMerchantNumber)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopy(activeMerchantNumber, 'merchant')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {copiedTarget === 'merchant' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Copié</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copier</span>
                          </>
                        )}
                      </button>

                      {devicePermissions.phoneAccessAccepted &&
                      devicePermissions.mvolaConsentAccepted ? (
                        <a
                          href={`tel:${encodeURIComponent(directUssdDial)}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                        >
                          <PhoneCall className="h-3.5 w-3.5" />
                          <span>Composer sur téléphone</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowPhoneDialConsent(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                        >
                          <PhoneCall className="h-3.5 w-3.5" />
                          <span>Composer USSD</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {showPhoneDialConsent && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-slate-100">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">
                          Autoriser l’ouverture du composeur téléphonique MVola ?
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          Acceptez pour préparer le code{' '}
                          <span className="font-mono font-semibold">{directUssdDial}</span> sur votre
                          téléphone.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowPhoneDialConsent(false)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Refuser
                        </button>
                        <a
                          href={`tel:${encodeURIComponent(directUssdDial)}`}
                          onClick={() => {
                            setShowPhoneDialConsent(false);
                            onUpdateDevicePermissions({
                              ...devicePermissions,
                              phoneAccessAccepted: true,
                              mvolaConsentAccepted: true,
                              consentUpdatedAt: Date.now(),
                            });
                          }}
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                        >
                          J’accepte et composer
                        </a>
                      </div>
                    </div>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900/90 dark:text-amber-300/90">
                    <span>
                      Code USSD {selectedMethodMeta.label} :{' '}
                      <strong className="font-mono">{selectedMethodMeta.ussdCode}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(directUssdDial, 'ussd')}
                      className="font-medium underline hover:no-underline"
                    >
                      {copiedTarget === 'ussd' ? 'Code copié !' : `Copier ${directUssdDial}`}
                    </button>
                  </div>
                </div>

                {/* Step 2: Submit Transaction Proof */}
                <form onSubmit={handleSubmitMobileMoney} className="mt-5 space-y-4">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Étape 2 — Confirmez votre transfert pour activer votre forfait Premium :
                  </div>

                  {!firebaseUser && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
                      <span>
                        Connectez-vous avec votre compte Google pour associer l’abonnement à votre
                        profil.
                      </span>
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                      >
                        Se connecter
                      </button>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Votre numéro {selectedMethodMeta.label} (expéditeur)
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={
                          method === 'mvola'
                            ? '034 12 345 67'
                            : method === 'airtel_money'
                            ? '033 12 345 67'
                            : '032 12 345 67'
                        }
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Référence / ID de transaction SMS
                      </label>
                      <input
                        type="text"
                        required
                        value={operatorRef}
                        onChange={(e) => setOperatorRef(e.target.value)}
                        placeholder="Ex. 261129458912 ou TXN84920"
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                      />
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Montant du forfait {selectedPlan.name}
                      </div>
                      <div className="font-display text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                        {formatAmount(selectedPlan.priceMGA, selectedPlan.priceEUR)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums dark:text-slate-400">
                        {formatSecondaryAmount(selectedPlan.priceMGA, selectedPlan.priceEUR)}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Envoi…</span>
                        </>
                      ) : (
                        <span>J’ai envoyé le paiement ({selectedMethodMeta.label})</span>
                      )}
                    </button>
                  </div>
                </form>
              </div>

              {/* Right Column: Latest Submission Status & User's Payment Requests */}
              <div className="flex flex-col gap-4 lg:col-span-5">
                {latestRequest ? (
                  latestRequest.status === 'en_attente' ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-5 dark:border-amber-900/60 dark:bg-amber-950/30">
                      <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                        <Clock className="h-5 w-5" />
                        <h3 className="font-display text-base font-semibold">
                          Paiement en attente de vérification
                        </h3>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                        Votre transfert <strong>{latestRequest.methodLabel}</strong> (réf. SMS{' '}
                        <span className="font-mono font-semibold">{latestRequest.operatorRef}</span>
                        ) a bien été transmis à l’administrateur. Votre forfait{' '}
                        <strong>{latestRequest.planName}</strong> s’activera automatiquement dès
                        confirmation.
                      </p>

                      <dl className="mt-4 space-y-1.5 border-t border-amber-200/70 pt-3 text-xs dark:border-amber-900/50">
                        <div className="flex justify-between">
                          <dt className="text-amber-800/80 dark:text-amber-300/80">Dossier</dt>
                          <dd className="font-mono font-semibold text-slate-900 dark:text-white">
                            {latestRequest.reference}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-amber-800/80 dark:text-amber-300/80">Montant</dt>
                          <dd className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                            {formatAmount(latestRequest.amountMGA, latestRequest.amountEUR)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ) : latestRequest.status === 'valide' ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-5 w-5" />
                          <h3 className="font-display text-base font-semibold">
                            Paiement validé · Premium actif
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadReceipt(latestRequest)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Reçu</span>
                        </button>
                      </div>
                      <p className="mt-2 text-xs text-emerald-900 dark:text-emerald-200">
                        Votre forfait <strong>{latestRequest.planName}</strong> (discussions
                        illimitées + {latestRequest.creditsToAdd} crédits) est actif.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-5 dark:border-rose-900/60 dark:bg-rose-950/30">
                      <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
                        <AlertCircle className="h-5 w-5" />
                        <h3 className="font-display text-base font-semibold">
                          Paiement non confirmé
                        </h3>
                      </div>
                      <p className="mt-2 text-xs text-rose-900 dark:text-rose-200">
                        {latestRequest.adminNote ||
                          'La référence SMS fournie n’a pas été retrouvée. Vérifiez le numéro destinataire et soumettez à nouveau.'}
                      </p>
                    </div>
                  )
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                    <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                      <Building2 className="h-4 w-4 text-blue-600" />
                      <h3 className="font-display text-sm font-semibold">
                        Activation Premium par Mobile Money
                      </h3>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Seuls les vrais paiements via MVola, Airtel Money ou Orange Money débloquent
                      les forfaits Premium et les discussions illimitées.
                    </p>
                    <div className="mt-4 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">MVola</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {formatPhoneDisplay(merchants.mvolaNumber || ADMIN_MVOLA_NUMBER)}
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Airtel Money</span>
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                          {merchants.airtelNumber
                            ? formatPhoneDisplay(merchants.airtelNumber)
                            : 'Via MVola / inter-réseau'}
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Orange Money</span>
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                          {merchants.orangeNumber
                            ? formatPhoneDisplay(merchants.orangeNumber)
                            : 'Via MVola / inter-réseau'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* User's own Mobile Money requests history */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Receipt className="h-4 w-4 text-slate-500" />
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        Mes demandes de paiement
                      </h3>
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {paymentRequests.length}
                    </span>
                  </div>

                  {paymentRequests.length === 0 ? (
                    <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                      {firebaseUser
                        ? 'Aucun paiement Mobile Money soumis sur ce compte.'
                        : 'Connectez-vous pour consulter l’historique de vos paiements.'}
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                      {paymentRequests.slice(0, 6).map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2 py-2.5">
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {item.planName} · {item.methodLabel}
                            </div>
                            <div className="truncate font-mono text-[11px] text-slate-500">
                              Réf SMS : {item.operatorRef}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                              {formatAmount(item.amountMGA, item.amountEUR)}
                            </div>
                            <div
                              className={`text-[11px] font-medium ${
                                item.status === 'valide'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : item.status === 'refuse'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {item.status === 'valide'
                                ? 'Validé'
                                : item.status === 'refuse'
                                ? 'Refusé'
                                : 'En attente'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* FAQ */}
            <section
              aria-labelledby="payment-faq-heading"
              className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#111827]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HelpCircle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <h2
                    id="payment-faq-heading"
                    className="font-display text-lg font-semibold text-slate-900 dark:text-white"
                  >
                    Questions fréquentes sur les paiements
                  </h2>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  MVola · Airtel Money · Orange Money
                </span>
              </div>

              <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                {PAYMENT_FAQ.map((item, idx) => {
                  const isOpen = openFaqIndex === idx;
                  return (
                    <div key={item.question} className="py-3 first:pt-1 last:pb-1">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                        className="flex w-full items-center justify-between gap-4 py-1 text-left text-sm font-medium text-slate-900 transition-colors hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                      >
                        <span>{item.question}</span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                            isOpen ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <p className="mt-2 pr-8 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {item.answer}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
