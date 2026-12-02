import React from 'react';
import {
  Check,
  CreditCard,
  Globe,
  Monitor,
  Moon,
  Search,
  Smartphone,
  Sparkles,
  Sun,
  Volume2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  FREE_CHAT_QUOTA_PER_12H,
  FREE_CHAT_WINDOW_MS,
  formatChatResetCountdown,
  getAIEngineTier,
  type AppSettings,
  type ChatLanguage,
  type ChatPersona,
  type DevicePermissions,
  type ResponseSpeed,
  type ThemeMode,
  type UserAccountProfile,
  type WebSearchMode,
  type WorkspaceModule,
} from '../types/studio';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  themeMode: ThemeMode;
  isDark: boolean;
  onChangeThemeMode: (mode: ThemeMode) => void;
  devicePermissions: DevicePermissions;
  onUpdateDevicePermissions: (next: DevicePermissions) => void;
  currentPlanId: UserAccountProfile['planId'];
  currentPlanName: string;
  credits: number;
  freeDiscussionsUsed: number;
  freeWindowStartedAtMs: number;
  isAdmin: boolean;
  onNavigate: (module: WorkspaceModule, billingTab?: 'upgrade' | 'revenues') => void;
}

const MODEL_OPTIONS: Array<{
  id: ChatPersona;
  name: string;
  subtitle: string;
  badgeText: string;
}> = [
  {
    id: 'chatgpt',
    name: 'Style ChatGPT',
    subtitle: 'Polyvalent, structuré et rapide pour le code, les idées et les explications claires.',
    badgeText: 'Équilibré & polyvalent',
  },
  {
    id: 'claude',
    name: 'Style Claude',
    subtitle: 'Rédaction soignée, analyse nuancée, documents longs et architecture logicielle.',
    badgeText: 'Analyse & rédaction',
  },
  {
    id: 'grok',
    name: 'Style Grok',
    subtitle: 'Direct, incisif, sans blabla inutile, idéal pour la veille web et les diagnostics.',
    badgeText: 'Direct & percutant',
  },
];

const SPEED_OPTIONS: Array<{
  id: ResponseSpeed;
  label: string;
  description: string;
}> = [
  {
    id: 'fast',
    label: 'Rapide',
    description: 'Réponse quasi instantanée et concise',
  },
  {
    id: 'balanced',
    label: 'Équilibré',
    description: 'Bon compromis rapidité et précision',
  },
  {
    id: 'deep',
    label: 'Approfondi',
    description: 'Réflexion étendue pour sujets complexes',
  },
];

const LANGUAGE_OPTIONS: Array<{ id: ChatLanguage; label: string }> = [
  { id: 'auto', label: 'Détection automatique (toutes langues)' },
  { id: 'fr', label: 'Français' },
  { id: 'mg', label: 'Malagasy' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'ar', label: 'العربية (Arabe)' },
  { id: 'zh', label: '中文 (Chinois)' },
  { id: 'de', label: 'Deutsch' },
  { id: 'pt', label: 'Português' },
  { id: 'ja', label: '日本語 (Japonais)' },
];

const THEME_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'light',
    label: 'Mode Clair',
    description: 'Interface lumineuse et nette',
    icon: Sun,
  },
  {
    id: 'dark',
    label: 'Mode Sombre',
    description: 'Confort visuel nocturne',
    icon: Moon,
  },
  {
    id: 'system',
    label: 'Système',
    description: 'Suit les réglages de l’appareil',
    icon: Monitor,
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  themeMode,
  isDark,
  onChangeThemeMode,
  devicePermissions,
  onUpdateDevicePermissions,
  currentPlanId,
  currentPlanName,
  credits,
  freeDiscussionsUsed,
  freeWindowStartedAtMs,
  isAdmin,
  onNavigate,
}) => {
  if (!isOpen) return null;
  const isUnlimited = currentPlanId !== 'free';
  const windowElapsed =
    freeWindowStartedAtMs > 0 ? Math.max(0, Date.now() - freeWindowStartedAtMs) : 0;
  const inActiveWindow = freeWindowStartedAtMs > 0 && windowElapsed < FREE_CHAT_WINDOW_MS;
  const isWaitingReset =
    !isUnlimited && inActiveWindow && freeDiscussionsUsed >= FREE_CHAT_QUOTA_PER_12H;
  const countdownText = inActiveWindow
    ? formatChatResetCountdown(Math.max(0, FREE_CHAT_WINDOW_MS - windowElapsed))
    : '12 h';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#0E131D]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2
              id="settings-modal-title"
              className="font-display text-lg font-semibold text-slate-900 dark:text-white"
            >
              Paramètres &amp; Modèles IA
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Choisissez votre style ChatGPT, Claude ou Grok, la vitesse de réponse et votre forfait.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les paramètres"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {/* Theme Selector: Clair / Sombre / Système */}
          <section>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isDark ? (
                  <Moon className="h-3.5 w-3.5 text-blue-400" />
                ) : (
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                )}
                <span>Thème de l’interface</span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {isDark ? 'Sombre actif' : 'Clair actif'}
              </span>
            </div>
            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = themeMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => onChangeThemeMode(option.id)}
                    aria-pressed={selected}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      selected
                        ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600 dark:border-blue-500 dark:bg-blue-950/35 dark:ring-blue-500'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Icon
                          className={`h-4 w-4 ${
                            selected
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        />
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          {option.label}
                        </span>
                      </div>
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {option.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Active AI Engine Tier status */}
          {(() => {
            const activeTier = getAIEngineTier(currentPlanId);
            return (
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <Zap className="h-3.5 w-3.5 text-amber-500" />
                    <span>Moteur &amp; Puissance de votre IA</span>
                  </div>
                  <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${activeTier.badgeClass}`}>
                    {activeTier.modelLabel}
                  </span>
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-100 bg-[#F8FAFC] p-3 dark:border-slate-800 dark:bg-[#0E131D]">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Puissance active</div>
                    <div className="mt-1 flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((lvl) => (
                        <span
                          key={lvl}
                          className={`h-2 flex-1 rounded-full ${
                            lvl <= activeTier.powerLevel
                              ? 'bg-amber-500 dark:bg-amber-400'
                              : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        />
                      ))}
                      <span className="ml-1 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                        {activeTier.powerLevel}/5
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-100 bg-[#F8FAFC] p-3 dark:border-slate-800 dark:bg-[#0E131D]">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Raisonnement logique</div>
                    <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                      Niveau {activeTier.thinkingLevel}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-100 bg-[#F8FAFC] p-3 dark:border-slate-800 dark:bg-[#0E131D]">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Mémoire de contexte</div>
                    <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                      {activeTier.contextLimit} messages
                    </div>
                  </div>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {activeTier.description}
                </p>
              </section>
            );
          })()}

          {/* Upgrade & Revenues Shortcut Card */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>Forfait actuel : {currentPlanName}</span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600 tabular-nums dark:text-slate-300">
                  {isUnlimited
                    ? `Discussions illimitées · ${credits} crédits Vidéo/Apps`
                    : isWaitingReset
                    ? `Cycle 12h atteint · Réinitialisation dans ${countdownText} · ${credits} crédits`
                    : `Cycle gratuit 12h (réinitialisation auto) · ${credits} crédits`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('billing', 'upgrade');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>Passer à un forfait supérieur</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate('billing', 'revenues');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Mes revenus (Admin)</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Model Style Selection: ChatGPT / Claude / Grok */}
          <section>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Mode d’intelligence artificielle par défaut
            </h3>
            <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
              {MODEL_OPTIONS.map((model) => {
                const selected = settings.defaultPersona === model.id;
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, defaultPersona: model.id })}
                    className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600 dark:border-blue-500 dark:bg-blue-950/30 dark:ring-blue-500'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {model.name}
                        </span>
                        {selected && <Check className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {model.subtitle}
                      </p>
                    </div>
                    <div className="mt-3 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                      {model.badgeText}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Response Speed Selector */}
          <section>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Zap className="h-3.5 w-3.5 text-amber-500" />
              <span>Vitesse de réponse</span>
            </div>
            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
              {SPEED_OPTIONS.map((sp) => {
                const selected = settings.responseSpeed === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, responseSpeed: sp.id })}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      selected
                        ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600 dark:border-blue-500 dark:bg-blue-950/30 dark:ring-blue-500'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        {sp.label}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {sp.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Language & Smart Toggles */}
          <section className="space-y-3 border-t border-slate-100 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center gap-2.5">
                <Globe className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Langue par défaut
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Malagasy, français, anglais, arabe, chinois et plus
                  </div>
                </div>
              </div>
              <select
                value={settings.defaultLanguage}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    defaultLanguage: e.target.value as ChatLanguage,
                  })
                }
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center gap-2.5">
                <Search className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Recherche Google &amp; Navigateur Internet
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Auto : cherche sur Google si c’est une question web, répond directement sinon
                  </div>
                </div>
              </div>
              <select
                value={settings.webSearchMode}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    webSearchMode: e.target.value as WebSearchMode,
                  })
                }
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="auto">Auto (Smart)</option>
                <option value="always">Toujours Google</option>
                <option value="off">IA seule (Direct)</option>
              </select>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Lecture vocale automatique des réponses
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Lit à voix haute chaque réponse terminée dans le chat
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoSpeakReplies}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, autoSpeakReplies: e.target.checked })
                }
                className="h-4 w-4 accent-blue-600"
              />
            </label>

            {/* Phone & MVola Explicit Permissions */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <Smartphone className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>Autorisations du téléphone &amp; MVola</span>
                </div>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {devicePermissions.phoneAccessAccepted ? 'Autorisé' : 'Sur demande'}
                </span>
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                <span>Accès composeur USSD MVola (#111#) &amp; numéro lié</span>
                <input
                  type="checkbox"
                  checked={
                    devicePermissions.phoneAccessAccepted &&
                    devicePermissions.mvolaConsentAccepted
                  }
                  onChange={(e) =>
                    onUpdateDevicePermissions({
                      ...devicePermissions,
                      phoneAccessAccepted: e.target.checked,
                      mvolaConsentAccepted: e.target.checked,
                      consentUpdatedAt: Date.now(),
                    })
                  }
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                <span>Accès microphone du téléphone (Dictée &amp; Voix IA)</span>
                <input
                  type="checkbox"
                  checked={devicePermissions.microphoneAccepted}
                  onChange={(e) =>
                    onUpdateDevicePermissions({
                      ...devicePermissions,
                      microphoneAccepted: e.target.checked,
                      consentUpdatedAt: Date.now(),
                    })
                  }
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-200 px-6 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
          >
            Enregistrer et fermer
          </button>
        </div>
      </div>
    </div>
  );
};
