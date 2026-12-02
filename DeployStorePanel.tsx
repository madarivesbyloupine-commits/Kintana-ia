import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  Rocket,
  Shield,
  Smartphone,
  Sparkles,
  Store,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  GeneratedAppProject,
  PublishedSiteRecord,
  UserAccountProfile,
  WorkspaceModule,
} from '../types/studio';
import { PWAInstallButton } from './PWAInstallButton';

interface DeployStorePanelProps {
  currentPlanId: UserAccountProfile['planId'];
  currentPlanName: string;
  userUid?: string;
  latestApp: GeneratedAppProject | null;
  onNavigate: (module: WorkspaceModule, billingTab?: 'upgrade' | 'revenues') => void;
  onRequireSignIn: () => void;
}

const DEFAULT_SHOWCASE_HTML = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ehdhd.kintana — Application Web & Mobile</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen flex flex-col justify-between">
  <header class="border-b border-slate-800 px-6 py-4 flex items-center justify-between max-w-5xl w-full mx-auto">
    <div class="font-bold text-lg text-white">ehdhd<span class="text-blue-400">.kintana</span></div>
    <a href="/" class="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white">Créer avec Kintana AI</a>
  </header>
  <main class="max-w-3xl mx-auto px-6 py-16 text-center">
    <h1 class="text-3xl sm:text-5xl font-bold text-white">Votre application est en ligne sur ehdhd.kintana</h1>
    <p class="mt-4 text-slate-400 text-sm sm:text-base">
      Prête pour les navigateurs web, l'installation Android PWA et la publication Google Play Store (TWA).
    </p>
  </main>
  <footer class="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
    Propulsé par Kintana AI
  </footer>
</body>
</html>`;

export const DeployStorePanel: React.FC<DeployStorePanelProps> = ({
  currentPlanId,
  currentPlanName,
  userUid,
  latestApp,
  onNavigate,
  onRequireSignIn,
}) => {
  const isPaidPlan = currentPlanId !== 'free';

  const [slug, setSlug] = useState(
    latestApp?.appName
      ? latestApp.appName.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'mon-app'
      : 'mon-app'
  );
  const [appName, setAppName] = useState(latestApp?.appName || 'Mon Application Kintana');
  const [customDomain, setCustomDomain] = useState('');
  const [useGeneratedApp, setUseGeneratedApp] = useState(Boolean(latestApp));
  const [sites, setSites] = useState<PublishedSiteRecord[]>([]);
  const [isPublishing, setIsPublishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publishedSuccess, setPublishedSuccess] = useState<PublishedSiteRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (latestApp) {
      setAppName(latestApp.appName);
      setUseGeneratedApp(true);
      const suggestedSlug = latestApp.appName
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '')
        .slice(0, 24);
      if (suggestedSlug && suggestedSlug !== 'ehdhd') {
        setSlug(suggestedSlug);
      }
    }
  }, [latestApp]);

  const loadSites = async () => {
    try {
      const res = await fetch('/api/deploy/sites');
      if (res.ok) {
        const data = (await res.json()) as { sites?: PublishedSiteRecord[] };
        if (Array.isArray(data.sites)) {
          setSites(data.sites);
        }
      }
    } catch {
      // Ignore network hiccup on initial list
    }
  };

  useEffect(() => {
    void loadSites();
  }, []);

  const cleanSlug = slug
    .trim()
    .toLowerCase()
    .replace(/\.kintana$/, '')
    .replace(/[^a-z0-9-]/g, '');

  const kintanaDomain = `${cleanSlug || 'mon-app'}.kintana`;
  const playPackageId = `mg.kintana.${cleanSlug.replace(/[^a-z0-9]/g, '') || 'studio'}`;

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setPublishedSuccess(null);

    if (!userUid) {
      setErrorMsg(
        'Veuillez vous inscrire ou vous connecter avec votre compte Kintana AI avant de publier votre site.'
      );
      onRequireSignIn();
      return;
    }

    if (!/^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/.test(cleanSlug)) {
      setErrorMsg(
        'Choisissez un nom de domaine valide (2 à 40 caractères : lettres minuscules, chiffres ou tirets, ex. monsite).'
      );
      return;
    }

    if (customDomain.trim() && !isPaidPlan) {
      setErrorMsg(
        'Le domaine privé personnalisé nécessite le forfait Découverte / Premium à 2 € (10 000 Ar).'
      );
      return;
    }

    const htmlToDeploy =
      useGeneratedApp && latestApp?.previewHtml ? latestApp.previewHtml : DEFAULT_SHOWCASE_HTML;

    setIsPublishing(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/deploy/publish', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug: cleanSlug,
          appName: appName.trim() || `${cleanSlug}.kintana`,
          description: latestApp?.description || `Application publiée sur ${cleanSlug}.kintana`,
          previewHtml: htmlToDeploy,
          customDomain: isPaidPlan ? customDomain.trim().toLowerCase() : '',
          planId: currentPlanId,
        }),
      });

      const payload = (await res.json()) as {
        site?: PublishedSiteRecord;
        error?: string;
      };
      if (!res.ok || !payload.site) {
        throw new Error(payload.error || 'Échec du déploiement.');
      }

      // Persist to Firestore if authenticated
      if (userUid) {
        const siteRef = doc(db, 'publishedSites', cleanSlug);
        try {
          const existing = await getDoc(siteRef);
          if (existing.exists()) {
            const owner = (existing.data() as { ownerUid?: string }).ownerUid;
            if (owner === userUid) {
              await updateDoc(siteRef, {
                appName: payload.site.appName,
                description: payload.site.description || '',
                previewHtml: htmlToDeploy,
                customDomain: payload.site.customDomain || '',
                isPrivateDomain: payload.site.isPrivateDomain,
                playPackageId: payload.site.playPackageId || playPackageId,
                updatedAt: serverTimestamp(),
              });
            }
          } else {
            await setDoc(siteRef, {
              slug: cleanSlug,
              kintanaDomain: payload.site.kintanaDomain,
              customDomain: payload.site.customDomain || '',
              ownerUid: userUid,
              appName: payload.site.appName,
              description: payload.site.description || '',
              previewHtml: htmlToDeploy,
              isPrivateDomain: payload.site.isPrivateDomain,
              playPackageId: payload.site.playPackageId || playPackageId,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (fsErr) {
          handleFirestoreError(fsErr, OperationType.WRITE, `publishedSites/${cleanSlug}`);
        }
      }

      setPublishedSuccess(payload.site);
      await loadSites();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erreur lors de la publication du domaine.'
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const handleDownloadPlayPack = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://kintana.app';
    const hostUrl = `${origin}/site/${cleanSlug || 'ehdhd'}`;
    const hostDomain = new URL(origin).hostname;

    const zip = new JSZip();

    zip.file(
      'manifest.webmanifest',
      JSON.stringify(
        {
          name: appName.trim() || `${cleanSlug || 'ehdhd'}.kintana`,
          short_name: (appName.trim() || cleanSlug || 'Kintana').slice(0, 12),
          start_url: `/site/${cleanSlug || 'ehdhd'}`,
          scope: `/site/${cleanSlug || 'ehdhd'}`,
          display: 'standalone',
          background_color: '#0F172A',
          theme_color: '#2563EB',
          icons: [
            { src: `${origin}/pwa-192x192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: `${origin}/pwa-512x512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
            {
              src: `${origin}/pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        null,
        2
      )
    );

    zip.file(
      'twa-manifest.json',
      JSON.stringify(
        {
          packageId: playPackageId,
          host: hostDomain,
          name: appName.trim() || 'Kintana AI App',
          launcherName: (appName.trim() || 'Kintana').slice(0, 12),
          display: 'standalone',
          themeColor: '#2563EB',
          navigationColor: '#0F172A',
          backgroundColor: '#0F172A',
          enableNotifications: true,
          startUrl: `/site/${cleanSlug || 'ehdhd'}`,
          iconUrl: `${origin}/pwa-512x512.png`,
          maskableIconUrl: `${origin}/pwa-maskable-512x512.png`,
          webManifestUrl: `${hostUrl}/manifest.webmanifest`,
          appVersionName: '1.0.0',
          appVersionCode: 1,
        },
        null,
        2
      )
    );

    zip.file(
      '.well-known/assetlinks.json',
      JSON.stringify(
        [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
              namespace: 'android_app',
              package_name: playPackageId,
              sha256_cert_fingerprints: ['REMPLACER_PAR_EMPREINTE_SHA256_PLAY_CONSOLE'],
            },
          },
        ],
        null,
        2
      )
    );

    zip.file(
      'PLAY_STORE_GUIDE.md',
      `# Déployer ${kintanaDomain} sur Google Play Store (Android TWA)

1. Prérequis :
   - Un compte Google Play Console (frais uniques de 25 USD demandés par Google).
   - Node.js 18+ installé sur votre ordinateur.

2. Générer le package Android (.aab) avec Bubblewrap :
   \`\`\`bash
   npm install -g @bubblewrap/cli
   bubblewrap init --manifest ${hostUrl}/manifest.webmanifest
   bubblewrap build
   \`\`\`

3. Lier votre empreinte SHA-256 :
   - Récupérez l'empreinte SHA-256 de votre clé de signature Google Play.
   - Renseignez-la dans \`.well-known/assetlinks.json\` (ou dans la variable PLAY_SHA256_FINGERPRINT du serveur).

4. Publier sur Google Play Console :
   - Téléversez le fichier \`app-release-bundle.aab\` généré par Bubblewrap dans votre fiche Google Play Console.
   - Package Android configuré : \`${playPackageId}\`.
`
    );

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `play-store-pack-${cleanSlug || 'kintana'}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F8FAFC] p-4 sm:p-6 dark:bg-[#0B0F17]">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
              Déploiement .kintana, Domaine Privé &amp; Google Play Store
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Publiez votre application sur un domaine <span className="font-mono font-semibold">.kintana</span> (ex.{' '}
              <span className="font-mono">ehdhd.kintana</span>), débloquez un domaine privé avec le forfait à 2 €
              et préparez votre package Android Play Store.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <PWAInstallButton />
            {!userUid && (
              <button
                type="button"
                onClick={onRequireSignIn}
                className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                Se connecter pour sauvegarder
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Domain & Publishing Form */}
          <div className="space-y-5 lg:col-span-7">
            <form
              onSubmit={handlePublish}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]"
            >
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  1. Publier sur un domaine .kintana
                </h2>
              </div>

              <div className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nom de votre application / site
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    placeholder="Ex. : Boutique EHDHD"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Sous-domaine public gratuit (.kintana)
                  </label>
                  <div className="mt-1 flex items-center rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 focus-within:border-blue-500 dark:border-slate-700 dark:bg-[#0B0F17]">
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={slug}
                      onChange={(e) =>
                        setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                      }
                      placeholder="ehdhd"
                      className="min-w-0 flex-1 bg-transparent font-mono text-sm text-slate-900 focus:outline-none dark:text-white"
                    />
                    <span className="ml-2 font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                      .kintana
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Exemple : <span className="font-mono">ehdhd.kintana</span> · Lien live serveur :{' '}
                    <span className="font-mono">/site/{cleanSlug || 'ehdhd'}</span>
                  </p>
                </div>

                {/* Source selector */}
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 dark:border-slate-800 dark:bg-[#0B0F17]">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Contenu à déployer
                  </div>
                  <div className="mt-2 flex flex-col gap-2 text-xs">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <input
                        type="radio"
                        checked={useGeneratedApp && Boolean(latestApp)}
                        disabled={!latestApp}
                        onChange={() => setUseGeneratedApp(true)}
                        className="accent-blue-600"
                      />
                      <span>
                        {latestApp
                          ? `Projet généré dans Sites Web & Apps (${latestApp.appName})`
                          : 'Aucun projet généré dans Sites Web & Apps pour le moment'}
                      </span>
                    </label>
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <input
                        type="radio"
                        checked={!useGeneratedApp || !latestApp}
                        onChange={() => setUseGeneratedApp(false)}
                        className="accent-blue-600"
                      />
                      <span>Page vitrine d’application prête pour Google &amp; Play Store</span>
                    </label>
                  </div>
                </div>

                {/* Private Domain Section (2€ Premium Gate) */}
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                      {isPaidPlan ? (
                        <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Lock className="h-4 w-4 text-amber-500" />
                      )}
                      <span>Domaine privé personnalisé (.mg, .com, .fr)</span>
                    </div>
                    <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                      {isPaidPlan ? `Débloqué (${currentPlanName})` : 'Premium 2 € / 10 000 Ar'}
                    </span>
                  </div>

                  {isPaidPlan ? (
                    <div className="mt-3">
                      <input
                        type="text"
                        value={customDomain}
                        onChange={(e) => setCustomDomain(e.target.value)}
                        placeholder="Ex. : monentreprise.mg ou app.ehdhd.com (optionnel)"
                        className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                      />
                      <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Ajoutez un enregistrement DNS <span className="font-mono">CNAME</span> pointant
                        vers votre domaine hôte pour activer le certificat SSL HTTPS.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-blue-50/80 p-3 dark:bg-blue-950/30">
                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        Pour utiliser votre propre <strong>domaine privé</strong> (sans{' '}
                        <span className="font-mono">.kintana</span>), passez à l’offre Premium
                        Découverte à <strong>2 € (10 000 Ar)</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigate('billing', 'upgrade')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Passer à Premium 2 €</span>
                      </button>
                    </div>
                  )}
                </div>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                    {errorMsg}
                  </div>
                )}

                {publishedSuccess && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                    <div className="flex items-center gap-2 font-semibold">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Déployé avec succès : {publishedSuccess.kintanaDomain}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <a
                        href={publishedSuccess.liveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <span>Ouvrir le site en direct</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          copyValue(
                            'live-url',
                            `${window.location.origin}${publishedSuccess.liveUrl}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-200"
                      >
                        {copiedKey === 'live-url' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>Copier le lien</span>
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isPublishing}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
                >
                  {isPublishing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Déploiement en cours…</span>
                    </>
                  ) : (
                    <>
                      <Rocket className="h-4 w-4" />
                      <span>Déployer sur {kintanaDomain}</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Published Domains List */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Domaines .kintana en ligne
              </h2>
              <div className="mt-3 space-y-2.5">
                {sites.map((s) => (
                  <div
                    key={s.slug}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#0B0F17]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {s.kintanaDomain}
                        {s.customDomain && (
                          <span className="ml-2 text-emerald-600 dark:text-emerald-400">
                            · {s.customDomain}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-slate-500 dark:text-slate-400">
                        {s.appName}
                      </div>
                    </div>
                    <a
                      href={s.liveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <span>Visiter</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Google Play Store & Android TWA Launch Pack */}
          <div className="space-y-5 lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center gap-2">
                <Store className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  2. Déployer sur Google &amp; Play Store
                </h2>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Votre application Kintana AI est déjà configurée en <strong>PWA installable</strong>{' '}
                (Web App Manifest + Service Worker + icônes Android) et prête pour l’empaquetage{' '}
                <strong>Trusted Web Activity (.aab)</strong> sur Google Play Console.
              </p>

              <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 text-xs dark:border-slate-800 dark:bg-[#0B0F17]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">ID Package Android</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {playPackageId}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Manifest Web / PWA</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">Actif</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Asset Links Android</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    /.well-known/assetlinks.json
                  </span>
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                <button
                  type="button"
                  onClick={handleDownloadPlayPack}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <Download className="h-4 w-4" />
                  <span>Télécharger le Pack Google Play Store (.zip)</span>
                </button>

                <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <Smartphone className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>Tester l’installation Android directe</span>
                  </div>
                  <PWAInstallButton compact />
                </div>
              </div>

              <div className="mt-4 border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <strong>Étapes pour publier sur le Play Store :</strong>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>
                    Téléchargez le pack ci-dessus contenant <span className="font-mono">twa-manifest.json</span>{' '}
                    et <span className="font-mono">assetlinks.json</span>.
                  </li>
                  <li>
                    Générez votre fichier Android <span className="font-mono">.aab</span> avec{' '}
                    <span className="font-mono">npx @bubblewrap/cli build</span>.
                  </li>
                  <li>
                    Téléversez le <span className="font-mono">.aab</span> sur votre compte{' '}
                    <strong>Google Play Console</strong> (frais Google Play Developer requis).
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
