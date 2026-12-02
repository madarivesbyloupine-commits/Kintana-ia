import React, { useEffect, useState } from 'react';
import { signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Check,
  Loader2,
  LogOut,
  ShieldCheck,
  Smartphone,
  UserPlus,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import {
  ADMIN_EMAIL,
  type ChatLanguage,
  type DevicePermissions,
  type UserAccountProfile,
} from '../types/studio';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  firebaseUser: FirebaseUser | null;
  profile: UserAccountProfile | null;
  onProfileSaved: (profile: UserAccountProfile) => void;
  onSignedOut: () => void;
  defaultLanguage: ChatLanguage;
  currentPlanId: UserAccountProfile['planId'];
  currentPlanName: string;
  currentCredits: number;
  currentFreeDiscussionsUsed: number;
  currentFreeWindowStartedAtMs: number;
  devicePermissions: DevicePermissions;
  onUpdateDevicePermissions: (next: DevicePermissions) => void;
}

function sanitizeHandleOrDomain(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 40);
  return cleaned.length >= 2 ? cleaned : `user_${Math.floor(1000 + Math.random() * 9000)}`;
}

function detectOperatorLabel(digits: string): string | null {
  if (digits.startsWith('034') || digits.startsWith('038')) return 'MVola (Telma)';
  if (digits.startsWith('033')) return 'Airtel Money';
  if (digits.startsWith('032') || digits.startsWith('037')) return 'Orange Money';
  return null;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  firebaseUser,
  profile,
  onProfileSaved,
  onSignedOut,
  defaultLanguage,
  currentFreeDiscussionsUsed,
  currentFreeWindowStartedAtMs,
  devicePermissions,
  onUpdateDevicePermissions,
}) => {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<ChatLanguage>(defaultLanguage);
  const [mvolaConsentAccepted, setMvolaConsentAccepted] = useState(
    devicePermissions.mvolaConsentAccepted
  );
  const [phoneAccessAccepted, setPhoneAccessAccepted] = useState(
    devicePermissions.phoneAccessAccepted
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setUsername(profile.username);
      setPhone(profile.phone ?? '');
      setPreferredLanguage(profile.preferredLanguage ?? defaultLanguage);
      setMvolaConsentAccepted(
        profile.mvolaConsentAccepted ?? devicePermissions.mvolaConsentAccepted
      );
      setPhoneAccessAccepted(
        profile.phoneAccessAccepted ?? devicePermissions.phoneAccessAccepted
      );
    } else if (firebaseUser) {
      setDisplayName((prev) => prev || firebaseUser.displayName?.slice(0, 80) || '');
      setUsername((prev) => {
        if (prev.trim().length >= 2) return prev;
        const baseHandle = firebaseUser.email?.split('@')[0] || firebaseUser.displayName || 'membre';
        return sanitizeHandleOrDomain(baseHandle);
      });
      setPreferredLanguage(defaultLanguage);
    }
  }, [firebaseUser, profile, defaultLanguage, devicePermissions]);

  if (!isOpen) return null;

  const phoneDigits = phone.replace(/\D/g, '');
  const detectedOperator = detectOperatorLabel(phoneDigits);

  const handleGoogleSignIn = async () => {
    if (phoneDigits && !mvolaConsentAccepted) {
      setErrorMsg(
        'Veuillez cocher votre consentement MVola / téléphone avant de continuer l’inscription.'
      );
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      const userRef = doc(db, 'users', user.uid);
      const privateRef = doc(db, 'users', user.uid, 'private', 'account');

      let snap;
      try {
        snap = await getDoc(userRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      }

      if (snap && snap.exists()) {
        const data = snap.data() as Omit<UserAccountProfile, 'email' | 'phone'>;
        let privEmail = user.email ?? undefined;
        let privPhone: string | undefined;
        let privPhoneAccepted = devicePermissions.phoneAccessAccepted;
        let privMvolaAccepted = devicePermissions.mvolaConsentAccepted;
        try {
          const privSnap = await getDoc(privateRef);
          if (privSnap.exists()) {
            const p = privSnap.data() as {
              email?: string;
              phone?: string;
              phoneAccessAccepted?: boolean;
              mvolaConsentAccepted?: boolean;
            };
            privEmail = p.email ?? privEmail;
            privPhone = p.phone;
            if (typeof p.phoneAccessAccepted === 'boolean') {
              privPhoneAccepted = p.phoneAccessAccepted;
            }
            if (typeof p.mvolaConsentAccepted === 'boolean') {
              privMvolaAccepted = p.mvolaConsentAccepted;
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}/private/account`);
        }

        const loaded: UserAccountProfile = {
          ...data,
          email: privEmail,
          phone: privPhone,
          phoneAccessAccepted: privPhoneAccepted,
          mvolaConsentAccepted: privMvolaAccepted,
        };
        onUpdateDevicePermissions({
          phoneAccessAccepted: privPhoneAccepted,
          mvolaConsentAccepted: privMvolaAccepted,
          microphoneAccepted: privPhoneAccepted || devicePermissions.microphoneAccepted,
          consentUpdatedAt: Date.now(),
        });
        onProfileSaved(loaded);
        setSuccessMsg('Connexion réussie ! Votre compte Kintana AI est actif.');
      } else {
        setDisplayName((prev) => prev || user.displayName?.slice(0, 80) || '');
        if (!username.trim()) {
          const baseHandle = user.email?.split('@')[0] || user.displayName || 'papi.mg';
          setUsername(sanitizeHandleOrDomain(baseHandle));
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de se connecter avec Google. Réessayez.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;

    const cleanName = displayName.trim().slice(0, 80);
    const cleanHandle = username
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .replace(/\.{2,}/g, '.')
      .replace(/^[._-]+|[._-]+$/g, '')
      .slice(0, 40);
    const cleanPhone = phone.trim().slice(0, 24);
    const cleanDigits = cleanPhone.replace(/\D/g, '');

    if (cleanName.length < 2) {
      setErrorMsg('Saisissez votre nom complet (minimum 2 caractères).');
      return;
    }
    if (!/^[a-z0-9][a-z0-9._-]{0,38}[a-z0-9]$/.test(cleanHandle)) {
      setErrorMsg(
        'L’identifiant ou domaine (ex. papi.mg) doit contenir 2 à 40 caractères valides (lettres, chiffres, points, _ ou -).'
      );
      return;
    }
    if (cleanPhone && (cleanDigits.length !== 10 || !cleanDigits.startsWith('03'))) {
      setErrorMsg('Saisissez un numéro malgache valide à 10 chiffres (ex. 034 / 038 / 033 / 032).');
      return;
    }
    if (cleanPhone && !mvolaConsentAccepted) {
      setErrorMsg(
        'Vous devez accepter l’utilisation de votre numéro MVola / téléphone pour enregistrer ce numéro.'
      );
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const userRef = doc(db, 'users', firebaseUser.uid);
    const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'account');

    try {
      const existing = await getDoc(userRef);
      if (existing.exists()) {
        await updateDoc(userRef, {
          displayName: cleanName,
          username: cleanHandle,
          preferredLanguage,
          updatedAt: serverTimestamp(),
        });
      } else {
        const assignedRole: UserAccountProfile['role'] =
          firebaseUser.email?.toLowerCase() === ADMIN_EMAIL && firebaseUser.emailVerified
            ? 'admin'
            : 'user';

        await setDoc(userRef, {
          uid: firebaseUser.uid,
          displayName: cleanName,
          username: cleanHandle,
          role: assignedRole,
          planId: 'free',
          planName: 'Gratuit',
          credits: 25,
          freeDiscussionsUsed: Math.min(1000, Math.max(0, Math.round(currentFreeDiscussionsUsed))),
          freeWindowStartedAtMs: Math.max(0, Math.round(currentFreeWindowStartedAtMs)),
          preferredLanguage,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const emailToSave = firebaseUser.email || `${firebaseUser.uid}@kintana.local`;
      const existingPriv = await getDoc(privateRef);
      const consentMs = Date.now();
      if (existingPriv.exists()) {
        await updateDoc(privateRef, {
          email: emailToSave,
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          phoneAccessAccepted,
          mvolaConsentAccepted,
          consentAcceptedAtMs: consentMs,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(privateRef, {
          ownerUid: firebaseUser.uid,
          email: emailToSave,
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          phoneAccessAccepted,
          mvolaConsentAccepted,
          consentAcceptedAtMs: consentMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      onUpdateDevicePermissions({
        phoneAccessAccepted,
        mvolaConsentAccepted,
        microphoneAccepted: phoneAccessAccepted,
        consentUpdatedAt: consentMs,
      });

      const updatedProfile: UserAccountProfile = {
        uid: firebaseUser.uid,
        displayName: cleanName,
        username: cleanHandle,
        role:
          profile?.role ??
          (firebaseUser.email?.toLowerCase() === ADMIN_EMAIL && firebaseUser.emailVerified
            ? 'admin'
            : 'user'),
        planId: profile?.planId ?? 'free',
        planName: profile?.planName ?? 'Gratuit',
        credits: profile?.credits ?? 25,
        freeDiscussionsUsed: profile?.freeDiscussionsUsed ?? currentFreeDiscussionsUsed,
        freeWindowStartedAtMs: profile?.freeWindowStartedAtMs ?? currentFreeWindowStartedAtMs,
        preferredLanguage,
        email: emailToSave,
        phone: cleanPhone || undefined,
        phoneAccessAccepted,
        mvolaConsentAccepted,
      };
      onProfileSaved(updatedProfile);
      setSuccessMsg(
        `Inscription (${cleanHandle}) et autorisations MVola / téléphone enregistrées.`
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
      } catch (wrappedErr) {
        setErrorMsg(
          wrappedErr instanceof Error
            ? 'Erreur lors de l’enregistrement du profil. Vérifiez votre connexion.'
            : 'Erreur Firestore.'
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    setIsLoading(true);
    try {
      await signOut(auth);
      onSignedOut();
      onClose();
    } catch {
      setErrorMsg('Erreur lors de la déconnexion.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#0E131D]">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2
              id="auth-modal-title"
              className="font-display text-base font-semibold text-slate-900 dark:text-white"
            >
              {firebaseUser ? 'Mon compte & Inscription' : 'Inscription & Connexion'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {!firebaseUser ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Inscrivez votre identifiant ou domaine (ex.{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  papi.mg
                </span>
                ), reliez votre numéro <strong>MVola</strong> et validez vos autorisations
                d’accès au téléphone.
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Identifiant ou domaine souhaité
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={username}
                  onChange={(e) =>
                    setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))
                  }
                  placeholder="Ex. : papi.mg ou monnom"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111827] dark:text-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Numéro MVola / Téléphone (optionnel)
                  </label>
                  {detectedOperator && (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {detectedOperator}
                    </span>
                  )}
                </div>
                <input
                  type="tel"
                  maxLength={24}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ex. : 034 12 345 67 ou 038 28 304 94"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111827] dark:text-white"
                />
              </div>

              {/* Explicit User Consent for Phone & MVola */}
              <div className="space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 dark:border-blue-900/60 dark:bg-blue-950/25">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <Smartphone className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>Consentement d’accès téléphone &amp; MVola</span>
                </div>
                <label className="flex cursor-pointer items-start gap-2.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={mvolaConsentAccepted}
                    onChange={(e) => setMvolaConsentAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                  />
                  <span>
                    <strong>J’accepte</strong> d’associer mon numéro MVola / téléphone pour faire
                    fonctionner mes paiements dans l’application.
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-2.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={phoneAccessAccepted}
                    onChange={(e) => setPhoneAccessAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                  />
                  <span>
                    <strong>J’autorise</strong> l’application à accéder aux fonctions de mon
                    téléphone (composeur USSD MVola <span className="font-mono">#111#</span> et
                    microphone vocal) uniquement à ma demande.
                  </span>
                </label>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isLoading}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Connexion en cours…</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {username.trim()
                        ? `S’inscrire (${username.trim()}) avec Google`
                        : 'S’inscrire / Se connecter avec Google'}
                    </span>
                  </>
                )}
              </button>

              {errorMsg && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSaveRegistration} className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#111827]">
                <div className="font-medium text-slate-900 dark:text-white">
                  Compte Google vérifié
                </div>
                <div className="mt-0.5 truncate text-slate-500 dark:text-slate-400">
                  {firebaseUser.email}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nom complet
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex. : Rakoto Jean"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111827] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Identifiant ou domaine (ex. : papi.mg)
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={username}
                  onChange={(e) =>
                    setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))
                  }
                  placeholder="Ex. : papi.mg ou ehdhd"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111827] dark:text-white"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {username.includes('.')
                    ? `Identifiant domaine actif : ${username}`
                    : `Sous-domaine associé : ${username || 'monnom'}.kintana`}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Téléphone MVola / Mobile Money
                  </label>
                  {detectedOperator && (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {detectedOperator}
                    </span>
                  )}
                </div>
                <input
                  type="tel"
                  maxLength={24}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ex. : 034 12 345 67"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111827] dark:text-white"
                />
              </div>

              {/* Explicit Consent Checkboxes */}
              <div className="space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 dark:border-blue-900/60 dark:bg-blue-950/25">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <Smartphone className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>Autorisations téléphone &amp; MVola</span>
                </div>
                <label className="flex cursor-pointer items-start gap-2.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={mvolaConsentAccepted}
                    onChange={(e) => setMvolaConsentAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                  />
                  <span>
                    <strong>J’accepte</strong> d’associer mon numéro MVola / téléphone à mon
                    compte pour pré-remplir et vérifier mes paiements.
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-2.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={phoneAccessAccepted}
                    onChange={(e) => setPhoneAccessAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                  />
                  <span>
                    <strong>J’autorise</strong> l’application à accéder aux fonctions de mon
                    téléphone (composeur USSD MVola <span className="font-mono">#111#</span> et
                    microphone vocal).
                  </span>
                </label>
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}

              {successMsg && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Déconnexion</span>
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Enregistrement…</span>
                    </>
                  ) : (
                    <span>{profile ? 'Mettre à jour le profil' : 'Finaliser mon inscription'}</span>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
