import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import express from "express";
import type { Request, Response } from "express";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey = "";

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Clé API serveur indisponible. Vérifiez la configuration dans Settings > Secrets.");
  }
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedAiClient;
}

function isTransientCapacityError(error: unknown): boolean {
  const lower = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("overloaded")
  );
}

function formatGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes("api_key_invalid") || lower.includes("permission_denied") || lower.includes("403")) {
    return {
      status: 403,
      message: "Clé API refusée ou invalide. Vérifiez votre clé GEMINI_API_KEY dans Settings > Secrets.",
    };
  }
  if (lower.includes("503") || lower.includes("unavailable") || lower.includes("high demand")) {
    return {
      status: 503,
      message: "Le service IA connaît un pic de trafic temporaire. Réessayez dans quelques secondes.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429")) {
    return {
      status: 429,
      message: "Quota temporairement atteint sur ce modèle. Patientez quelques instants avant de réessayer.",
    };
  }
  if (lower.includes("not_found") || lower.includes("404")) {
    return {
      status: 404,
      message: "Modèle IA introuvable sur l'API distante.",
    };
  }
  return {
    status: 500,
    message: raw || "Une erreur inattendue est survenue lors de l'appel à l'IA.",
  };
}

async function generateContentWithFallback(
  ai: GoogleGenAI,
  params: {
    primaryModel: "gemini-3.1-flash-lite" | "gemini-4-hydrogen";
    fallbackModel: "gemini-3.1-flash-lite" | "gemini-4-hydrogen";
    contents: unknown;
    config: Record<string, unknown>;
    fallbackThinkingLevel: ThinkingLevel;
  }
) {
  try {
    return await ai.models.generateContent({
      model: params.primaryModel,
      contents: params.contents as never,
      config: params.config as never,
    });
  } catch (primaryErr) {
    if (!isTransientCapacityError(primaryErr)) {
      const lower = (primaryErr instanceof Error ? primaryErr.message : String(primaryErr)).toLowerCase();
      if (lower.includes("api_key_invalid") || lower.includes("permission_denied") || lower.includes("403")) {
        throw primaryErr;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
    const fallbackConfig = {
      ...params.config,
      thinkingConfig: { thinkingLevel: params.fallbackThinkingLevel },
    };
    return await ai.models.generateContent({
      model: params.fallbackModel,
      contents: params.contents as never,
      config: fallbackConfig as never,
    });
  }
}

const PERSONA_CONFIG = {
  chatgpt: {
    label: "Polyvalent · Style ChatGPT",
    thinkingLevel: ThinkingLevel.MEDIUM,
    systemInstruction:
      "Tu es l'assistant polyvalent de Kintana AI (style ChatGPT). Réponds en français clair, structuré avec des titres nets, des listes actionnables et des exemples concrets. Si on te demande du code, fournis un code complet et propre.",
  },
  claude: {
    label: "Analytique · Style Claude",
    thinkingLevel: ThinkingLevel.HIGH,
    systemInstruction:
      "Tu es l'assistant analytique et rédactionnel de Kintana AI (style Claude). Réponds en français nuancé, rigoureux et approfondi. Structure ta réflexion, anticipe les cas limites techniques ou éditoriaux, et privilégie la précision littéraire et architecturale.",
  },
  grok: {
    label: "Direct · Style Grok",
    thinkingLevel: ThinkingLevel.LOW,
    systemInstruction:
      "Tu es l'assistant direct et vif de Kintana AI (style Grok). Réponds en français avec franchise, concision, esprit analytique percutant et zéro blabla inutile. Va droit à l'essentiel technique ou stratégique.",
  },
} as const;

interface PlanCatalogItem {
  id: "discovery" | "starter" | "pro" | "studio";
  name: string;
  audience: string;
  priceMGA: number;
  priceEUR: number;
  creditsPerMonth: number;
  features: string[];
}

export interface ResolvedAITier {
  planId: "free" | "discovery" | "starter" | "pro" | "studio";
  tierName: string;
  modelName: "gemini-3.1-flash-lite" | "gemini-4-hydrogen";
  fallbackModel: "gemini-3.1-flash-lite" | "gemini-4-hydrogen";
  modelLabel: string;
  powerLevel: number;
  thinkingLevel: ThinkingLevel;
  fallbackThinkingLevel: ThinkingLevel;
  contextLimit: number;
  systemDirective: string;
}

export function resolvePlanTierAi(
  rawPlanId?: string,
  speedKey: "fast" | "balanced" | "deep" = "fast"
): ResolvedAITier {
  const plan =
    rawPlanId === "discovery" ||
    rawPlanId === "starter" ||
    rawPlanId === "pro" ||
    rawPlanId === "studio"
      ? rawPlanId
      : "free";

  if (plan === "studio") {
    return {
      planId: "studio",
      tierName: "IA Ultra Studio (Gemini 4 Max Enterprise)",
      modelName: "gemini-4-hydrogen",
      fallbackModel: "gemini-3.1-flash-lite",
      modelLabel: "Gemini 4 Max Enterprise",
      powerLevel: 5,
      thinkingLevel: speedKey === "fast" ? ThinkingLevel.LOW : ThinkingLevel.HIGH,
      fallbackThinkingLevel: ThinkingLevel.MEDIUM,
      contextLimit: 60,
      systemDirective:
        "\n\n[MOTEUR IA ULTRA STUDIO - PUISSANCE MAX 5/5] Tu fonctionnes avec la puissance maximale de Kintana AI. Réponses de niveau architecte senior, exhaustives, rigoureuses et complètes.",
    };
  }

  if (plan === "pro") {
    return {
      planId: "pro",
      tierName: "IA Raisonnement Élite (Gemini 4 Deep Thinking)",
      modelName: "gemini-4-hydrogen",
      fallbackModel: "gemini-3.1-flash-lite",
      modelLabel: "Gemini 4 Deep Thinking Élite",
      powerLevel: 5,
      thinkingLevel: speedKey === "fast" ? ThinkingLevel.LOW : ThinkingLevel.HIGH,
      fallbackThinkingLevel: ThinkingLevel.MEDIUM,
      contextLimit: 50,
      systemDirective:
        "\n\n[MOTEUR IA RAISONNEMENT ÉLITE - PUISSANCE 5/5] Tu es le moteur haute réflexion de Kintana AI. Déploie une réflexion analytique approfondie, anticipe les cas limites et optimise chaque explication ou extrait de code.",
    };
  }

  if (plan === "starter") {
    return {
      planId: "starter",
      tierName: "IA Turbo Pro (Gemini 4 Équilibré)",
      modelName: "gemini-4-hydrogen",
      fallbackModel: "gemini-3.1-flash-lite",
      modelLabel: "Gemini 4 Turbo Équilibré",
      powerLevel: 4,
      thinkingLevel:
        speedKey === "deep"
          ? ThinkingLevel.HIGH
          : speedKey === "balanced"
          ? ThinkingLevel.MEDIUM
          : ThinkingLevel.LOW,
      fallbackThinkingLevel: ThinkingLevel.LOW,
      contextLimit: 30,
      systemDirective:
        "\n\n[MOTEUR IA TURBO PRO - PUISSANCE 4/5] Tu disposes d'un raisonnement équilibré multi-étapes et d'une mémoire de travail étendue.",
    };
  }

  if (plan === "discovery") {
    return {
      planId: "discovery",
      tierName: "IA Avancée (Gemini 4 Flash)",
      modelName: "gemini-4-hydrogen",
      fallbackModel: "gemini-3.1-flash-lite",
      modelLabel: "Gemini 4 Flash Hydrogen",
      powerLevel: 3,
      thinkingLevel: speedKey === "deep" ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      fallbackThinkingLevel: ThinkingLevel.LOW,
      contextLimit: 20,
      systemDirective:
        "\n\n[MOTEUR IA AVANCÉE - PUISSANCE 3/5] Tu bénéficies de la nouvelle génération Gemini 4 Flash. Offre des explications précises, fluides et directes.",
    };
  }

  // Free Tier
  return {
    planId: "free",
    tierName: "IA Gratuite (Flash Lite)",
    modelName: "gemini-3.1-flash-lite",
    fallbackModel: "gemini-4-hydrogen",
    modelLabel: "Gemini 3.1 Flash Lite",
    powerLevel: 1,
    thinkingLevel: ThinkingLevel.MINIMAL,
    fallbackThinkingLevel: ThinkingLevel.LOW,
    contextLimit: 10,
    systemDirective:
      "\n\n[MOTEUR IA GRATUITE FLASH LITE] Réponds rapidement, de manière claire, concise et directe.",
  };
}

const DEFAULT_OFFERS_CATALOG: Record<"discovery" | "starter" | "pro" | "studio", PlanCatalogItem> = {
  discovery: {
    id: "discovery",
    name: "Découverte",
    audience: "Pour démarrer en illimité à petit prix",
    priceMGA: 10000,
    priceEUR: 2,
    creditsPerMonth: 100,
    features: [
      "IA Avancée Gemini 4 Hydrogen (Puissance 3/5)",
      "Discussions Chat IA illimitées (sans limite de 12 h)",
      "Mémoire augmentée à 20 messages de contexte",
      "100 crédits Vidéo & Création Sites/Apps",
      "Domaine privé personnalisé débloqué (.mg, .com, .fr)",
    ],
  },
  starter: {
    id: "starter",
    name: "Essentiel",
    audience: "Pour freelances & étudiants",
    priceMGA: 25000,
    priceEUR: 5,
    creditsPerMonth: 300,
    features: [
      "IA Turbo Pro Gemini 4 (Puissance 4/5 · Raisonnement Medium)",
      "Mémoire étendue à 30 messages de contexte",
      "Discussions illimitées avec les 3 personas (ChatGPT, Claude & Grok)",
      "300 crédits Vidéo & Création Sites/Apps",
      "Domaine privé + Export vidéo WebM & ZIP",
    ],
  },
  pro: {
    id: "pro",
    name: "Créateur Pro",
    audience: "Pour créateurs & développeurs",
    priceMGA: 75000,
    priceEUR: 15,
    creditsPerMonth: 1500,
    features: [
      "IA Raisonnement Élite (Puissance 5/5 · Deep Thinking High)",
      "Mémoire profonde de 50 messages de contexte",
      "Architecture de code avancée & priorité de calcul",
      "1 500 crédits Vidéo & Création Sites/Apps",
      "Génération de scènes vidéo jusqu’à 20 secondes",
    ],
  },
  studio: {
    id: "studio",
    name: "Studio Équipe",
    audience: "Pour agences & entreprises",
    priceMGA: 195000,
    priceEUR: 39,
    creditsPerMonth: 5000,
    features: [
      "IA Ultra Studio Entreprise (Puissance Max 5/5 · Contexte 60 messages)",
      "Débit et allocation de calcul maximale pour l'équipe",
      "Création de sites et vidéo ultra-prioritaire",
      "5 000 crédits Vidéo & Création Sites/Apps",
      "Support prioritaire & export multi-projets",
    ],
  },
};

let offersCatalog: Record<"discovery" | "starter" | "pro" | "studio", PlanCatalogItem> = {
  discovery: { ...DEFAULT_OFFERS_CATALOG.discovery, features: [...DEFAULT_OFFERS_CATALOG.discovery.features] },
  starter: { ...DEFAULT_OFFERS_CATALOG.starter, features: [...DEFAULT_OFFERS_CATALOG.starter.features] },
  pro: { ...DEFAULT_OFFERS_CATALOG.pro, features: [...DEFAULT_OFFERS_CATALOG.pro.features] },
  studio: { ...DEFAULT_OFFERS_CATALOG.studio, features: [...DEFAULT_OFFERS_CATALOG.studio.features] },
};

interface StoredTransaction {
  id: string;
  reference: string;
  planId: "discovery" | "starter" | "pro" | "studio";
  planName: string;
  method: "mvola" | "airtel_money" | "orange_money";
  methodLabel: string;
  amountMGA: number;
  amountEUR: number;
  accountMasked: string;
  operatorRef: string;
  buyerUid?: string;
  buyerEmail?: string;
  status: "valide" | "en_attente" | "refuse";
  ussdCode?: string;
  ussdInstruction?: string;
  createdAt: string;
}

const transactionsStore: StoredTransaction[] = [];

interface StoredPayoutConfig {
  method: "mvola" | "airtel_money" | "orange_money" | "carte_bancaire" | "paypal";
  destinationMasked: string;
  holderName: string;
  updatedAt: string;
}

interface StoredPayoutRecord {
  id: string;
  reference: string;
  methodLabel: string;
  destinationMasked: string;
  amountMGA: number;
  amountEUR: number;
  status: "enregistre_manuel";
  note?: string;
  createdAt: string;
}

interface ServerLogItem {
  id: string;
  timestamp: string;
  level: "info" | "warn" | "error";
  route: string;
  statusCode: number;
  message: string;
}

const serverLogs: ServerLogItem[] = [];

function pushServerLog(
  level: "info" | "warn" | "error",
  route: string,
  statusCode: number,
  message: string
) {
  const cleanMsg = String(message || "")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[CLE_MASQUEE]")
    .slice(0, 240);
  serverLogs.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    level,
    route,
    statusCode,
    message: cleanMsg,
  });
  if (serverLogs.length > 200) {
    serverLogs.length = 200;
  }
}

const ADMIN_EMAIL = "asaenligne1640@gmail.com";
const ADMIN_MVOLA_NUMBER = "0382830494";

let firebaseWebApiKey = "";
try {
  const cfgPath = path.resolve(__dirname, "firebase-applet-config.json");
  if (fs.existsSync(cfgPath)) {
    const parsedCfg = JSON.parse(fs.readFileSync(cfgPath, "utf-8")) as { apiKey?: string };
    firebaseWebApiKey = parsedCfg.apiKey || "";
  }
} catch {
  // Ignore config read error
}

interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

async function verifyUserRequest(req: Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.authorization || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken || !firebaseWebApiKey) return null;
  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!verifyRes.ok) return null;
    const data = (await verifyRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const matched = data.users?.[0];
    if (!matched?.localId) return null;
    return {
      uid: matched.localId,
      email: matched.email,
      emailVerified: Boolean(matched.emailVerified),
    };
  } catch {
    return null;
  }
}

async function verifyAdminRequest(req: Request): Promise<boolean> {
  const user = await verifyUserRequest(req);
  return Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL
  );
}

function getPaymentProviderStatus() {
  const mvolaApiConnected = Boolean(process.env.MVOLA_MERCHANT_API_KEY?.trim());
  const airtelApiConnected = Boolean(process.env.AIRTEL_MONEY_API_KEY?.trim());
  const orangeApiConnected = Boolean(process.env.ORANGE_MONEY_API_KEY?.trim());
  return {
    mvolaApiConnected,
    airtelApiConnected,
    orangeApiConnected,
    mode:
      mvolaApiConnected || airtelApiConnected || orangeApiConnected
        ? ("api_connected" as const)
        : ("manual_verification" as const),
  };
}

const merchantSettingsStore = {
  adminEmail: ADMIN_EMAIL,
  holderName: "Asa En Ligne",
  mvolaNumber: ADMIN_MVOLA_NUMBER,
  airtelNumber: "",
  orangeNumber: "",
  updatedAt: new Date().toISOString(),
};

let payoutConfigStore: StoredPayoutConfig | null = {
  method: "mvola",
  destinationMasked: `${ADMIN_MVOLA_NUMBER.slice(0, 3)} ${ADMIN_MVOLA_NUMBER.slice(3, 5)} ${ADMIN_MVOLA_NUMBER.slice(5, 8)} ${ADMIN_MVOLA_NUMBER.slice(8)}`,
  holderName: `Admin Kintana AI (${ADMIN_EMAIL})`,
  updatedAt: new Date().toISOString(),
};
const payoutHistoryStore: StoredPayoutRecord[] = [];

interface ServerPublishedSite {
  slug: string;
  kintanaDomain: string;
  customDomain?: string;
  ownerUid?: string;
  appName: string;
  description?: string;
  previewHtml: string;
  isPrivateDomain: boolean;
  playPackageId: string;
  liveUrl: string;
  updatedAt: string;
}

const DEFAULT_SHOWCASE_SITE: ServerPublishedSite = {
  slug: "ehdhd",
  kintanaDomain: "ehdhd.kintana",
  appName: "EHDHD Studio · Vitrine Kintana",
  description: "Exemple d'application et vitrine web déployée sur le domaine ehdhd.kintana",
  isPrivateDomain: false,
  playPackageId: "mg.kintana.ehdhd",
  liveUrl: "/site/ehdhd",
  updatedAt: new Date().toISOString(),
  previewHtml: `<!doctype html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ehdhd.kintana — Déploiement Kintana AI</title>
  <link rel="manifest" href="/site/ehdhd/manifest.webmanifest" />
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen flex flex-col justify-between">
  <header class="border-b border-slate-800 px-6 py-4 flex items-center justify-between max-w-5xl w-full mx-auto">
    <div class="font-bold text-lg tracking-tight text-white">ehdhd<span class="text-blue-400">.kintana</span></div>
    <a href="/" class="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500">Ouvrir Kintana AI</a>
  </header>
  <main class="max-w-3xl mx-auto px-6 py-16 text-center">
    <div class="inline-block rounded-lg border border-blue-800 bg-blue-950/60 px-3 py-1 text-xs font-medium text-blue-300">Domaine .kintana actif</div>
    <h1 class="mt-5 text-3xl sm:text-5xl font-bold tracking-tight text-white">Bienvenue sur ehdhd.kintana</h1>
    <p class="mt-4 text-sm sm:text-base text-slate-400 leading-relaxed">
      Ce site est hébergé et prêt pour une installation Android (PWA / Google Play Store TWA). Passez au forfait Découverte à 2 € (10 000 Ar) pour associer votre propre domaine privé (.mg, .com, .fr).
    </p>
    <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
      <a href="/" class="rounded-xl bg-white px-5 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-200">Personnaliser ce site</a>
    </div>
  </main>
  <footer class="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
    Propulsé par Kintana AI · Domaine public .kintana
  </footer>
</body>
</html>`,
};

const publishedSitesStore = new Map<string, ServerPublishedSite>([
  ["ehdhd", DEFAULT_SHOWCASE_SITE],
]);

const DATA_DIR = path.resolve(__dirname, "data");
const STORE_FILE = path.join(DATA_DIR, "kintana-store.json");

interface PersistedServerStore {
  transactions: StoredTransaction[];
  merchantSettings: typeof merchantSettingsStore;
  payoutConfig: StoredPayoutConfig | null;
  payoutHistory: StoredPayoutRecord[];
  offersCatalog: Record<"discovery" | "starter" | "pro" | "studio", PlanCatalogItem>;
  publishedSites: ServerPublishedSite[];
  serverLogs: ServerLogItem[];
}

function persistServerStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const payload: PersistedServerStore = {
      transactions: transactionsStore.slice(0, 500),
      merchantSettings: merchantSettingsStore,
      payoutConfig: payoutConfigStore,
      payoutHistory: payoutHistoryStore.slice(0, 200),
      offersCatalog,
      publishedSites: Array.from(publishedSitesStore.values()).slice(0, 250),
      serverLogs: serverLogs.slice(0, 200),
    };
    const tmpPath = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf-8");
    fs.renameSync(tmpPath, STORE_FILE);
  } catch (err) {
    console.error("Failed to persist kintana store:", err);
  }
}

function loadServerStore() {
  try {
    if (!fs.existsSync(STORE_FILE)) {
      persistServerStore();
      return;
    }
    const raw = fs.readFileSync(STORE_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<PersistedServerStore>;
    if (Array.isArray(parsed.transactions)) {
      transactionsStore.splice(0, transactionsStore.length, ...parsed.transactions.slice(0, 500));
    }
    if (parsed.merchantSettings && typeof parsed.merchantSettings === "object") {
      Object.assign(merchantSettingsStore, parsed.merchantSettings);
    }
    if (parsed.payoutConfig !== undefined) {
      payoutConfigStore = parsed.payoutConfig;
    }
    if (Array.isArray(parsed.payoutHistory)) {
      const normalized = parsed.payoutHistory.map((p) => ({
        ...p,
        status: "enregistre_manuel" as const,
      }));
      payoutHistoryStore.splice(0, payoutHistoryStore.length, ...normalized.slice(0, 200));
    }
    if (parsed.offersCatalog && typeof parsed.offersCatalog === "object") {
      for (const tier of ["discovery", "starter", "pro", "studio"] as const) {
        const candidate = parsed.offersCatalog[tier];
        if (candidate && typeof candidate.priceMGA === "number" && candidate.priceMGA > 0) {
          offersCatalog[tier] = {
            ...DEFAULT_OFFERS_CATALOG[tier],
            ...candidate,
            id: tier,
          };
        }
      }
    }
    if (Array.isArray(parsed.publishedSites)) {
      for (const site of parsed.publishedSites) {
        if (site && typeof site.slug === "string" && site.previewHtml) {
          publishedSitesStore.set(site.slug, site);
        }
      }
    }
    if (Array.isArray(parsed.serverLogs)) {
      serverLogs.splice(0, serverLogs.length, ...parsed.serverLogs.slice(0, 200));
    }
  } catch (err) {
    console.error("Failed to load kintana store:", err);
  }
}

loadServerStore();

// Sliding-window rate limiter per IP
function createRateLimiter(windowMs: number, maxRequests: number, label: string) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: () => void) => {
    const ip =
      (typeof req.headers["x-forwarded-for"] === "string"
        ? req.headers["x-forwarded-for"].split(",")[0].trim()
        : "") ||
      req.ip ||
      "local";
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      pushServerLog("warn", req.path, 429, `Limite de requêtes atteinte (${label}) pour ${ip}`);
      res.status(429).json({
        error: `Trop de requêtes (${label}). Patientez quelques instants avant de réessayer.`,
      });
      return;
    }
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 2000) {
      for (const [k, v] of hits.entries()) {
        if (v.every((ts) => now - ts >= windowMs)) hits.delete(k);
      }
    }
    next();
  };
}

const aiRateLimiter = createRateLimiter(60_000, 25, "appels IA");
const checkoutRateLimiter = createRateLimiter(10 * 60_000, 10, "paiements Mobile Money");
const deployRateLimiter = createRateLimiter(10 * 60_000, 15, "publications .kintana");
const adminRateLimiter = createRateLimiter(60_000, 60, "espace administrateur");

const app = express();
app.use(express.json({ limit: "4mb" }));
app.use("/api/chat", aiRateLimiter);
app.use("/api/video", aiRateLimiter);
app.use("/api/apps", aiRateLimiter);
app.use("/api/tools", aiRateLimiter);
app.use("/api/search", aiRateLimiter);
app.use("/api/audio", aiRateLimiter);
app.use("/api/payments/checkout", checkoutRateLimiter);
app.use("/api/deploy/publish", deployRateLimiter);
app.use("/api/admin", adminRateLimiter);

const LANGUAGE_DIRECTIVES: Record<string, string> = {
  auto: "Détecte automatiquement la langue du dernier message de l'utilisateur (malagasy, français, anglais, espagnol, arabe, chinois, allemand, portugais, japonais ou toute autre langue) et réponds naturellement et couramment dans cette même langue.",
  fr: "Réponds exclusivement en français clair et naturel.",
  mg: "Mamaly amin'ny teny malagasy madio, mazava ary voajanahary foana.",
  en: "Respond exclusively in clear, natural English.",
  es: "Responde exclusivamente en español claro y natural.",
  ar: "أجب حصرياً باللغة العربية الفصحى الواضحة والطبيعية.",
  zh: "请完全使用清晰自然的简体中文回答。",
  de: "Antworte ausschließlich in klarem, natürlichem Deutsch.",
  pt: "Responda exclusivamente em português claro e natural.",
  ja: "明瞭で自然な日本語のみで回答してください。",
};

function extractSafeGroundingSources(
  chunks: Array<{ web?: { uri?: string; title?: string } }> | undefined
): Array<{ title: string; uri: string; hostname: string }> {
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const results: Array<{ title: string; uri: string; hostname: string }> = [];

  for (const chunk of chunks) {
    const rawUri = chunk?.web?.uri;
    if (typeof rawUri !== "string" || !rawUri) continue;
    try {
      const parsed = new URL(rawUri);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
      if (seen.has(parsed.href)) continue;
      seen.add(parsed.href);
      results.push({
        title: (chunk?.web?.title || parsed.hostname).slice(0, 140),
        uri: parsed.href,
        hostname: parsed.hostname.replace(/^www\./, ""),
      });
    } catch {
      // Ignore malformed URIs
    }
  }
  return results;
}

function shouldUseWebSearch(
  lastUserText: string,
  mode: "auto" | "always" | "off"
): boolean {
  if (mode === "off") return false;
  if (mode === "always") return true;

  const text = lastUserText.trim().toLowerCase();
  if (!text) return false;

  // Explicit URL or domain reference
  if (/(https?:\/\/|www\.|\.(com|mg|fr|org|net|io|ai|kintana)\b)/i.test(text)) {
    return true;
  }

  // Real-time, news, people, prices, weather, or explicit web search intent
  const webIntentPattern =
    /(actualit|news|aujourd['’]?hui|maintenant|en ce moment|2025|2026|2027|m[ée]t[ée]o|prix|tarif|cours de|taux de|qui est|c['’]est qui|biographie|r[ée]sultat|classement|horaire|adresse|google|internet|navigateur|cherche sur|recherche|trouve(-|\s)moi|dernier|derni[èe]re|nouveau|nouvelle|pr[ée]sident|ministre|entreprise|soci[ée]t[ée]|vaovao|androany|iza moa|vidiny|weather|who is|latest|current|today)/i;

  if (webIntentPattern.test(text)) {
    return true;
  }

  // Simple discussions, greetings, translation, coding, creative writing -> AI answers directly
  return false;
}

// 1. Multi-model Chat Endpoint (SSE streaming + smart Google Search grounding)
app.post("/api/chat", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      messages?: Array<{ role?: string; text?: string }>;
      persona?: string;
      language?: string;
      speed?: string;
      webSearchMode?: string;
      webSearch?: boolean;
      planId?: string;
      freeDiscussionsUsed?: number;
      freeWindowStartedAtMs?: number;
      attachment?: { name?: string; mimeType?: string; base64?: string };
    };

    const FREE_CHAT_WINDOW_MS = 12 * 60 * 60 * 1000;
    const isFreePlan = !body.planId || body.planId === "free";
    const startedAtMs =
      typeof body.freeWindowStartedAtMs === "number" &&
      Number.isFinite(body.freeWindowStartedAtMs) &&
      body.freeWindowStartedAtMs > 0
        ? body.freeWindowStartedAtMs
        : 0;
    const elapsedMs = startedAtMs > 0 ? Math.max(0, Date.now() - startedAtMs) : 0;
    const windowExpired = startedAtMs > 0 && elapsedMs >= FREE_CHAT_WINDOW_MS;
    const effectiveUsed = windowExpired ? 0 : Number(body.freeDiscussionsUsed ?? 0);

    if (isFreePlan && startedAtMs > 0 && !windowExpired && effectiveUsed >= 10) {
      const remainingMs = Math.max(60000, FREE_CHAT_WINDOW_MS - elapsedMs);
      const totalMinutes = Math.ceil(remainingMs / 60000);
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      const countdown =
        hours === 0
          ? `${minutes} min`
          : minutes === 0
          ? `${hours} h`
          : `${hours} h ${String(minutes).padStart(2, "0")} min`;
      res.status(403).json({
        error: `Limite du cycle gratuit (12 h) atteinte. Réinitialisation automatique dans ${countdown}, ou passez à une offre Premium (dès 2 € / 10 000 Ar) pour discuter en illimité.`,
      });
      return;
    }

    const personaKey =
      body.persona === "claude" || body.persona === "grok" ? body.persona : "chatgpt";
    const config = PERSONA_CONFIG[personaKey];
    const langKey =
      typeof body.language === "string" && body.language in LANGUAGE_DIRECTIVES
        ? body.language
        : "auto";
    const languageDirective = LANGUAGE_DIRECTIVES[langKey];

    const resolvedSearchMode: "auto" | "always" | "off" =
      body.webSearchMode === "always" || body.webSearchMode === "off" || body.webSearchMode === "auto"
        ? body.webSearchMode
        : body.webSearch === false
        ? "off"
        : "auto";

    const speedKey =
      body.speed === "deep" || body.speed === "balanced" ? body.speed : "fast";
    const tierAi = resolvePlanTierAi(body.planId, speedKey);

    const speedDirective =
      speedKey === "fast"
        ? "\n\nMode Rapide activé : réponds immédiatement, sans préambule inutile, avec une structure claire, concise et directe."
        : speedKey === "deep"
        ? "\n\nMode Approfondi activé : développe une analyse détaillée, nuancée et exhaustive."
        : "";

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const cleanMessages = rawMessages
      .filter(
        (m): m is { role: "user" | "model"; text: string } =>
          (m.role === "user" || m.role === "model") &&
          typeof m.text === "string" &&
          m.text.trim().length > 0
      )
      .slice(-tierAi.contextLimit);

    if (cleanMessages.length === 0) {
      res.status(400).json({ error: "Veuillez saisir un message avant d'envoyer." });
      return;
    }

    const lastUserMessage = [...cleanMessages].reverse().find((m) => m.role === "user");
    const lastUserText = lastUserMessage?.text ?? "";
    const useWebSearch = shouldUseWebSearch(lastUserText, resolvedSearchMode);
    const hasExplicitUrl = /https?:\/\//i.test(lastUserText);

    const ai = getAiClient();

    const contents = cleanMessages.map((msg, idx) => {
      const isLastUser = idx === cleanMessages.length - 1 && msg.role === "user";
      const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [
        { text: msg.text.slice(0, 16000) },
      ];

      if (
        isLastUser &&
        body.attachment &&
        typeof body.attachment.base64 === "string" &&
        typeof body.attachment.mimeType === "string" &&
        body.attachment.mimeType.startsWith("image/") &&
        body.attachment.base64.length <= 3_500_000
      ) {
        parts.unshift({
          inlineData: {
            data: body.attachment.base64,
            mimeType: body.attachment.mimeType,
          },
        });
      }

      return {
        role: msg.role,
        parts,
      };
    });

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    res.write(
      `data: ${JSON.stringify({
        webUsed: useWebSearch,
        searchMode: resolvedSearchMode,
        aiTier: {
          name: tierAi.tierName,
          modelName: tierAi.modelName,
          modelLabel: tierAi.modelLabel,
          powerLevel: tierAi.powerLevel,
          thinkingLevel: tierAi.thinkingLevel,
        },
      })}\n\n`
    );

    const webDirective = useWebSearch
      ? "\n\nRecherche Google en temps réel activée : utilise l'outil Google Search pour vérifier les faits récents, personnes, actualités, prix ou sites web et appuie ta réponse sur des sources fiables."
      : "\n\nRéponse directe activée : réponds toi-même directement et naturellement à cette discussion ou question sans lancer de recherche internet.";

    const systemInstruction = `${config.systemInstruction}\n\nInstruction de langue : ${languageDirective}${speedDirective}${webDirective}${tierAi.systemDirective}`;

    const searchTools = useWebSearch
      ? hasExplicitUrl
        ? [{ googleSearch: {} }, { urlContext: {} }]
        : [{ googleSearch: {} }]
      : undefined;

    const collectedChunks: Array<{ web?: { uri?: string; title?: string } }> = [];
    const collectedQueries = new Set<string>();
    let hasSentDelta = false;

    let clientAborted = false;
    req.on("close", () => {
      clientAborted = true;
    });

    const runStreamAttempt = async (
      modelName: "gemini-3.1-flash-lite" | "gemini-4-hydrogen",
      thinkingLevel: ThinkingLevel,
      tools?: Array<Record<string, unknown>>
    ) => {
      const stream = await ai.models.generateContentStream({
        model: modelName,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel },
          ...(tools ? { tools } : {}),
        },
      });

      for await (const chunk of stream) {
        if (clientAborted || res.writableEnded) break;
        const textChunk = chunk.text ?? "";
        if (textChunk) {
          hasSentDelta = true;
          res.write(`data: ${JSON.stringify({ delta: textChunk })}\n\n`);
        }
        const metadata = chunk.candidates?.[0]?.groundingMetadata;
        if (Array.isArray(metadata?.groundingChunks)) {
          collectedChunks.push(...metadata.groundingChunks);
        }
        if (Array.isArray(metadata?.webSearchQueries)) {
          for (const q of metadata.webSearchQueries) {
            if (typeof q === "string" && q.trim()) {
              collectedQueries.add(q.trim());
            }
          }
        }
      }
    };

    const primaryModel = tierAi.modelName;
    const primaryThinking = tierAi.thinkingLevel;
    const fallbackModel = tierAi.fallbackModel;
    const fallbackThinking = tierAi.fallbackThinkingLevel;

    try {
      await runStreamAttempt(primaryModel, primaryThinking, searchTools);
    } catch (firstErr) {
      if (hasSentDelta || clientAborted) throw firstErr;
      await new Promise((r) => setTimeout(r, 200));
      try {
        await runStreamAttempt(fallbackModel, fallbackThinking, searchTools);
      } catch (secondErr) {
        if (hasSentDelta || clientAborted) throw secondErr;
        if (useWebSearch && resolvedSearchMode === "auto") {
          res.write(`data: ${JSON.stringify({ webUsed: false, searchMode: "auto" })}\n\n`);
          await runStreamAttempt("gemini-3.1-flash-lite", ThinkingLevel.MINIMAL, undefined);
        } else {
          throw secondErr;
        }
      }
    }

    if (!clientAborted && !res.writableEnded) {
      const sources = extractSafeGroundingSources(collectedChunks);
      const searchQueries = Array.from(collectedQueries).slice(0, 6);
      if (sources.length > 0 || searchQueries.length > 0) {
        res.write(
          `data: ${JSON.stringify({
            sources: sources.map((s) => ({ title: s.title, uri: s.uri })),
            searchQueries,
          })}\n\n`
        );
      }

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    }
  } catch (error) {
    const formatted = formatGeminiError(error);
    pushServerLog("error", "/api/chat", formatted.status, formatted.message);
    persistServerStore();
    if (!res.headersSent) {
      res.status(formatted.status).json({ error: formatted.message });
    } else if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
      res.end();
    }
  }
});

// 2. AI Video Motion Storyboard Endpoint
app.post("/api/video/storyboard", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      prompt?: string;
      style?: string;
      aspectRatio?: string;
      durationSeconds?: number;
      persona?: string;
      speed?: string;
      planId?: string;
    };

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (prompt.length < 4 || prompt.length > 2000) {
      res.status(400).json({ error: "Décrivez la vidéo souhaitée (entre 4 et 2000 caractères)." });
      return;
    }

    const style =
      body.style === "anime" ||
      body.style === "minimaliste" ||
      body.style === "documentaire"
        ? body.style
        : "cinematique";
    const aspectRatio = body.aspectRatio === "9:16" ? "9:16" : "16:9";
    const totalDuration = Math.min(24, Math.max(8, Number(body.durationSeconds) || 12));
    const persona =
      body.persona === "claude" || body.persona === "grok" ? body.persona : "chatgpt";
    const speedKey =
      body.speed === "deep" || body.speed === "balanced" ? body.speed : "fast";
    const tierAi = resolvePlanTierAi(body.planId, speedKey);

    const personaDirective =
      persona === "claude"
        ? "Style narratif Claude : narration élégante, poétique et structurée, transitions douces."
        : persona === "grok"
        ? "Style narratif Grok : accroches percutantes, rythme nerveux et messages directs sans détour."
        : "Style narratif ChatGPT : script clair, commercialement efficace et accessible.";

    const ai = getAiClient();

    const response = await generateContentWithFallback(ai, {
      primaryModel: tierAi.modelName,
      fallbackModel: tierAi.fallbackModel,
      fallbackThinkingLevel: tierAi.fallbackThinkingLevel,
      contents: `Conçois un storyboard vidéo animé complet en français pour ce brief : "${prompt}".
Style visuel demandé : ${style}. Format : ${aspectRatio}. Durée totale cible : ${totalDuration} secondes réparties sur 4 scènes cohérentes.
${personaDirective}
Chaque scène doit avoir des couleurs hexadécimales contrastées et harmonieuses (primaryColor sombre ou profond, secondaryColor complémentaire, accentColor vif mais lisible), un titre court de scène, un sous-titre de narration (max 14 mots), un titre cinétique court affiché à l'écran (max 5 mots), un type visuel adapté, et un mouvement de caméra.`,
      config: {
        systemInstruction:
          "Tu es un directeur artistique et réalisateur motion design francophone. Retourne strictement du JSON conforme au schéma fourni, avec des couleurs hexadécimales valides (#RRGGBB) et des durées dont la somme égale la durée demandée.",
        thinkingConfig: { thinkingLevel: tierAi.thinkingLevel },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING, description: "Titre court du film ou clip vidéo." },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  subtitle: { type: Type.STRING },
                  kineticHeadline: { type: Type.STRING },
                  durationSec: { type: Type.NUMBER },
                  visualType: {
                    type: Type.STRING,
                    enum: ["particles", "waves", "geometric", "horizon", "typography"],
                  },
                  cameraMotion: {
                    type: Type.STRING,
                    enum: ["zoom-in", "pan-left", "pan-right", "orbit"],
                  },
                  primaryColor: { type: Type.STRING },
                  secondaryColor: { type: Type.STRING },
                  accentColor: { type: Type.STRING },
                  tempo: {
                    type: Type.STRING,
                    enum: ["lent", "modere", "dynamique"],
                  },
                },
                required: [
                  "title",
                  "subtitle",
                  "kineticHeadline",
                  "durationSec",
                  "visualType",
                  "cameraMotion",
                  "primaryColor",
                  "secondaryColor",
                  "accentColor",
                  "tempo",
                ],
              },
            },
          },
          required: ["title", "scenes"],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim()) as {
      title?: string;
      scenes?: Array<Record<string, unknown>>;
    };

    const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes.slice(0, 6) : [];
    if (rawScenes.length === 0) {
      throw new Error("Impossible de structurer les scènes vidéo pour cette requête.");
    }

    const hexRegex = /^#[0-9A-Fa-f]{6}$/;
    const scenes = rawScenes.map((s, idx) => ({
      id: `scene-${idx + 1}`,
      title: typeof s.title === "string" ? s.title : `Scène ${idx + 1}`,
      subtitle: typeof s.subtitle === "string" ? s.subtitle : prompt,
      kineticHeadline:
        typeof s.kineticHeadline === "string" ? s.kineticHeadline : `Séquence ${idx + 1}`,
      durationSec: Math.max(2, Math.min(8, Number(s.durationSec) || 3)),
      visualType:
        s.visualType === "waves" ||
        s.visualType === "geometric" ||
        s.visualType === "horizon" ||
        s.visualType === "typography"
          ? s.visualType
          : "particles",
      cameraMotion:
        s.cameraMotion === "pan-left" ||
        s.cameraMotion === "pan-right" ||
        s.cameraMotion === "orbit"
          ? s.cameraMotion
          : "zoom-in",
      primaryColor:
        typeof s.primaryColor === "string" && hexRegex.test(s.primaryColor)
          ? s.primaryColor
          : "#0F172A",
      secondaryColor:
        typeof s.secondaryColor === "string" && hexRegex.test(s.secondaryColor)
          ? s.secondaryColor
          : "#1E293B",
      accentColor:
        typeof s.accentColor === "string" && hexRegex.test(s.accentColor)
          ? s.accentColor
          : "#2563EB",
      tempo:
        s.tempo === "lent" || s.tempo === "dynamique" ? s.tempo : "modere",
    }));

    const computedDuration = scenes.reduce((acc, sc) => acc + sc.durationSec, 0);

    res.json({
      id: crypto.randomUUID(),
      title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title : "Création Vidéo",
      prompt,
      style,
      aspectRatio,
      totalDurationSec: computedDuration,
      scenes,
      createdAt: Date.now(),
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    pushServerLog("error", "/api/video/storyboard", formatted.status, formatted.message);
    persistServerStore();
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. AI Web Application Generator Endpoint
app.post("/api/apps/generate", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      prompt?: string;
      framework?: string;
      projectType?: string;
      persona?: string;
      speed?: string;
      planId?: string;
      currentHtml?: string;
    };

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (prompt.length < 4 || prompt.length > 4000) {
      res.status(400).json({ error: "Décrivez le site web ou l'application à créer (4 à 4000 caractères)." });
      return;
    }

    const framework = body.framework === "react-cdn" ? "react-cdn" : "html-tailwind";
    const projectType = body.projectType === "website" ? "website" : "app";
    const persona =
      body.persona === "claude" || body.persona === "grok" ? body.persona : "chatgpt";
    const speedKey =
      body.speed === "deep" || body.speed === "balanced" ? body.speed : "fast";
    const tierAi = resolvePlanTierAi(body.planId, speedKey);

    const currentHtml =
      typeof body.currentHtml === "string" && body.currentHtml.length <= 40000
        ? body.currentHtml
        : undefined;

    const ai = getAiClient();

    const iterationContext = currentHtml
      ? `\nVoici le code HTML actuel à améliorer/modifier selon la nouvelle instruction de l'utilisateur :\n\`\`\`html\n${currentHtml}\n\`\`\`\n`
      : "";

    const techRequirement =
      framework === "react-cdn"
        ? "Utilise React 18 UMD + ReactDOM + Babel Standalone via CDN et Tailwind CSS CDN (`https://cdn.tailwindcss.com`) dans un document HTML5 autonome (`previewHtml`) afin qu'il fonctionne directement dans un iframe sandbox sans étape de build."
        : "Utilise HTML5 sémantique + Tailwind CSS CDN (`https://cdn.tailwindcss.com`) + JavaScript ES6 propre et interactif dans un document HTML5 autonome (`previewHtml`).";

    const typeRequirement =
      projectType === "website"
        ? "Type demandé : SITE WEB complet (barre de navigation responsive, section Hero soignée, présentation des services/produits, témoignages ou tarifs, formulaire de contact ou panier interactif fonctionnel, et pied de page)."
        : "Type demandé : APPLICATION WEB interactive (tableau de bord ou outil métier avec manipulation d'état en direct, formulaires, filtres, calculs et feedback visuel immédiat).";

    const personaStyle =
      persona === "claude"
        ? "Approche Claude : typographie éditoriale raffinée, mise en page aérée, micro-textes soignés."
        : persona === "grok"
        ? "Approche Grok : design moderne à fort contraste, direct et orienté conversion/efficacité."
        : "Approche ChatGPT : architecture claire, complète, ergonomique et immédiatement exploitable.";

    const response = await generateContentWithFallback(ai, {
      primaryModel: tierAi.modelName,
      fallbackModel: tierAi.fallbackModel,
      fallbackThinkingLevel: tierAi.fallbackThinkingLevel,
      contents: `Crée un projet web complet, interactif, élégant et utilisable immédiatement en français pour : "${prompt}".
${typeRequirement}
${techRequirement}
${personaStyle}
${iterationContext}
${tierAi.systemDirective}
Assure un design soigné (contraste WCAG AA, espacements propres, responsive, zéro erreur console, toutes les interactions/boutons fonctionnels). N'utilise pas alert() ou confirm() natifs.`,
      config: {
        systemInstruction:
          "Tu es un ingénieur full-stack et web designer senior. Retourne strictement du JSON conforme au schéma demandé. `previewHtml` doit être un document HTML complet <!DOCTYPE html>...</html> fonctionnel de bout en bout. Fournis également 2 à 3 fichiers structurés dans `files` (ex: index.html, styles.css ou app.js).",
        thinkingConfig: { thinkingLevel: tierAi.thinkingLevel },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            appName: { type: Type.STRING },
            description: { type: Type.STRING },
            previewHtml: {
              type: Type.STRING,
              description: "Document HTML5 complet autonome avec Tailwind CDN et script interactif.",
            },
            files: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  language: { type: Type.STRING },
                  content: { type: Type.STRING },
                },
                required: ["path", "language", "content"],
              },
            },
          },
          required: ["appName", "description", "previewHtml", "files"],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim()) as {
      appName?: string;
      description?: string;
      previewHtml?: string;
      files?: Array<{ path?: string; language?: string; content?: string }>;
    };

    if (!parsed.previewHtml || parsed.previewHtml.trim().length < 40) {
      throw new Error("La génération du code de l'application a échoué.");
    }

    const cleanFiles = Array.isArray(parsed.files) && parsed.files.length > 0
      ? parsed.files
          .filter((f) => typeof f.path === "string" && typeof f.content === "string")
          .map((f) => ({
            path: f.path as string,
            language: typeof f.language === "string" ? f.language : "html",
            content: f.content as string,
          }))
      : [{ path: "index.html", language: "html", content: parsed.previewHtml }];

    res.json({
      id: crypto.randomUUID(),
      appName: parsed.appName || "Application Générée",
      description: parsed.description || prompt,
      prompt,
      framework,
      previewHtml: parsed.previewHtml,
      files: cleanFiles,
      createdAt: Date.now(),
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    pushServerLog("error", "/api/apps/generate", formatted.status, formatted.message);
    persistServerStore();
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. Real Mobile Money Payments Checkout & Admin Verification (MVola, Airtel Money, Orange Money)
app.get("/api/payments/plans", (_req: Request, res: Response) => {
  res.json({
    plans: Object.values(offersCatalog),
    providerStatus: getPaymentProviderStatus(),
  });
});

app.get("/api/payments/merchants", (_req: Request, res: Response) => {
  res.json({ merchants: merchantSettingsStore });
});

app.post("/api/payments/merchants", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    res.status(403).json({
      error: `Configuration marchande réservée à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }

  const body = req.body as {
    holderName?: string;
    mvolaNumber?: string;
    airtelNumber?: string;
    orangeNumber?: string;
  };

  const holderName = typeof body.holderName === "string" ? body.holderName.trim().slice(0, 80) : "";
  const mvolaDigits = (typeof body.mvolaNumber === "string" ? body.mvolaNumber : "").replace(/\D/g, "");
  const airtelDigits = (typeof body.airtelNumber === "string" ? body.airtelNumber : "").replace(/\D/g, "");
  const orangeDigits = (typeof body.orangeNumber === "string" ? body.orangeNumber : "").replace(/\D/g, "");

  if (holderName.length < 2) {
    res.status(400).json({ error: "Indiquez le nom du titulaire officiel." });
    return;
  }
  if (mvolaDigits.length !== 10 || (!mvolaDigits.startsWith("034") && !mvolaDigits.startsWith("038"))) {
    res.status(400).json({ error: "Numéro MVola invalide (10 chiffres commençant par 034 ou 038)." });
    return;
  }
  if (airtelDigits && (airtelDigits.length !== 10 || !airtelDigits.startsWith("033"))) {
    res.status(400).json({ error: "Numéro Airtel Money invalide (10 chiffres commençant par 033)." });
    return;
  }
  if (orangeDigits && (orangeDigits.length !== 10 || (!orangeDigits.startsWith("032") && !orangeDigits.startsWith("037")))) {
    res.status(400).json({ error: "Numéro Orange Money invalide (10 chiffres commençant par 032 ou 037)." });
    return;
  }

  merchantSettingsStore.holderName = holderName;
  merchantSettingsStore.mvolaNumber = mvolaDigits;
  merchantSettingsStore.airtelNumber = airtelDigits;
  merchantSettingsStore.orangeNumber = orangeDigits;
  merchantSettingsStore.updatedAt = new Date().toISOString();
  pushServerLog("info", "/api/payments/merchants", 200, `Numéros marchands mis à jour (${mvolaDigits})`);
  persistServerStore();

  res.json({ merchants: merchantSettingsStore });
});

app.get("/api/payments/transactions", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    res.status(403).json({ error: `Consultation des transactions réservée à l'administrateur (${ADMIN_EMAIL}).` });
    return;
  }
  res.json({ transactions: transactionsStore.slice(0, 50) });
});

app.post("/api/payments/checkout", async (req: Request, res: Response) => {
  const verifiedUser = await verifyUserRequest(req);
  const body = req.body as {
    planId?: string;
    method?: string;
    phone?: string;
    operatorRef?: string;
  };

  if (
    body.planId !== "discovery" &&
    body.planId !== "starter" &&
    body.planId !== "pro" &&
    body.planId !== "studio"
  ) {
    res.status(400).json({ error: "Forfait sélectionné invalide." });
    return;
  }

  const plan = offersCatalog[body.planId];
  const method = body.method;

  if (method !== "mvola" && method !== "airtel_money" && method !== "orange_money") {
    res.status(400).json({
      error: "Pour passer en Premium, utilisez un vrai paiement Mobile Money : MVola, Airtel Money ou Orange Money.",
    });
    return;
  }

  const digits = (typeof body.phone === "string" ? body.phone : "").replace(/\D/g, "");
  if (digits.length !== 10) {
    res.status(400).json({
      error: "Veuillez saisir votre numéro mobile malgache à 10 chiffres (ex. 034 12 345 67).",
    });
    return;
  }

  const operatorRef = typeof body.operatorRef === "string" ? body.operatorRef.trim().slice(0, 64) : "";
  if (operatorRef.length < 4) {
    res.status(400).json({
      error: "Saisissez l'identifiant / référence de transaction SMS reçue après votre transfert Mobile Money.",
    });
    return;
  }

  let methodLabel = "";
  let ussdCode = "";
  let ussdInstruction = "";
  let prefix = "";
  let merchantTarget = merchantSettingsStore.mvolaNumber || ADMIN_MVOLA_NUMBER;

  if (method === "mvola") {
    if (!digits.startsWith("034") && !digits.startsWith("038")) {
      res.status(400).json({
        error: "Un numéro MVola (Yas / Telma) doit commencer par 034 ou 038.",
      });
      return;
    }
    methodLabel = "MVola";
    prefix = "MVO";
    merchantTarget = merchantSettingsStore.mvolaNumber || ADMIN_MVOLA_NUMBER;
    ussdCode = `#111*1*2*${merchantTarget}*${plan.priceMGA}#`;
    ussdInstruction = `Transfert MVola de ${plan.priceMGA.toLocaleString("fr-FR")} Ar vers le ${merchantTarget} (Réf SMS : ${operatorRef}). En attente de vérification par l'administrateur.`;
  } else if (method === "airtel_money") {
    if (!digits.startsWith("033")) {
      res.status(400).json({
        error: "Un numéro Airtel Money doit commencer par 033.",
      });
      return;
    }
    methodLabel = "Airtel Money";
    prefix = "AIR";
    merchantTarget = merchantSettingsStore.airtelNumber || merchantSettingsStore.mvolaNumber || ADMIN_MVOLA_NUMBER;
    ussdCode = "*400#";
    ussdInstruction = `Transfert Airtel Money de ${plan.priceMGA.toLocaleString("fr-FR")} Ar vers le ${merchantTarget} (Réf SMS : ${operatorRef}). En attente de vérification par l'administrateur.`;
  } else {
    if (!digits.startsWith("032") && !digits.startsWith("037")) {
      res.status(400).json({
        error: "Un numéro Orange Money doit commencer par 032 ou 037.",
      });
      return;
    }
    methodLabel = "Orange Money";
    prefix = "ORA";
    merchantTarget = merchantSettingsStore.orangeNumber || merchantSettingsStore.mvolaNumber || ADMIN_MVOLA_NUMBER;
    ussdCode = "#144#";
    ussdInstruction = `Transfert Orange Money de ${plan.priceMGA.toLocaleString("fr-FR")} Ar vers le ${merchantTarget} (Réf SMS : ${operatorRef}). En attente de vérification par l'administrateur.`;
  }

  const accountMasked = `${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  const randomCode = crypto.randomInt(100000, 999999);
  const tx: StoredTransaction = {
    id: crypto.randomUUID(),
    reference: `${prefix}-2026-${randomCode}`,
    planId: plan.id,
    planName: plan.name,
    method,
    methodLabel,
    amountMGA: plan.priceMGA,
    amountEUR: plan.priceEUR,
    accountMasked,
    operatorRef,
    ...(verifiedUser ? { buyerUid: verifiedUser.uid, buyerEmail: verifiedUser.email } : {}),
    status: "en_attente",
    ussdCode,
    ussdInstruction,
    createdAt: new Date().toISOString(),
  };

  transactionsStore.unshift(tx);
  pushServerLog("info", "/api/payments/checkout", 201, `Demande ${tx.reference} (${methodLabel} ${plan.priceMGA} Ar) soumise${verifiedUser ? ` par ${verifiedUser.email || verifiedUser.uid}` : ""}`);
  persistServerStore();

  res.status(201).json({
    transaction: tx,
    creditsAdded: 0,
  });
});

app.post("/api/payments/confirm", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    pushServerLog("warn", "/api/payments/confirm", 403, "Tentative non autorisée de validation de paiement");
    persistServerStore();
    res.status(403).json({
      error: `Validation de paiement réservée exclusivement à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }

  const body = req.body as { transactionId?: string };
  const txId = typeof body.transactionId === "string" ? body.transactionId.trim() : "";
  if (!txId) {
    res.status(400).json({ error: "Identifiant de transaction manquant." });
    return;
  }

  const tx = transactionsStore.find((item) => item.id === txId);
  if (!tx) {
    res.status(404).json({ error: "Transaction introuvable." });
    return;
  }

  const plan = offersCatalog[tx.planId];
  if (tx.status === "valide") {
    res.json({ transaction: tx, creditsAdded: 0 });
    return;
  }

  tx.status = "valide";
  pushServerLog("info", "/api/payments/confirm", 200, `Paiement ${tx.reference} validé (+${plan.creditsPerMonth} crédits)`);
  persistServerStore();
  res.json({
    transaction: tx,
    creditsAdded: plan.creditsPerMonth,
  });
});

app.post("/api/payments/reject", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    pushServerLog("warn", "/api/payments/reject", 403, "Tentative non autorisée de refus de paiement");
    persistServerStore();
    res.status(403).json({
      error: `Action réservée à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }

  const body = req.body as { transactionId?: string };
  const txId = typeof body.transactionId === "string" ? body.transactionId.trim() : "";
  const tx = transactionsStore.find((item) => item.id === txId);
  if (!tx) {
    res.status(404).json({ error: "Transaction introuvable." });
    return;
  }
  tx.status = "refuse";
  pushServerLog("info", "/api/payments/reject", 200, `Paiement ${tx.reference} refusé`);
  persistServerStore();
  res.json({ transaction: tx });
});

function computeRevenueTotals() {
  let grossMGA = 0;
  let pendingMGA = 0;
  for (const tx of transactionsStore) {
    if (tx.status === "valide") grossMGA += tx.amountMGA;
    else pendingMGA += tx.amountMGA;
  }
  let withdrawnMGA = 0;
  for (const rec of payoutHistoryStore) {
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
}

app.get("/api/payments/payouts", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    res.status(403).json({
      error: `Accès strictement réservé à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }
  res.json({
    totals: computeRevenueTotals(),
    config: payoutConfigStore,
    payouts: payoutHistoryStore,
    adminEmail: ADMIN_EMAIL,
    adminMvola: ADMIN_MVOLA_NUMBER,
  });
});

app.post("/api/payments/payout-config", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    res.status(403).json({
      error: `Modification réservée à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }
  const body = req.body as {
    method?: string;
    destination?: string;
    holderName?: string;
  };
  const method = body.method;
  const destination = typeof body.destination === "string" ? body.destination.trim() : "";
  const holderName = typeof body.holderName === "string" ? body.holderName.trim() : "";

  if (
    method !== "mvola" &&
    method !== "airtel_money" &&
    method !== "orange_money" &&
    method !== "carte_bancaire" &&
    method !== "paypal"
  ) {
    res.status(400).json({ error: "Canal de récupération invalide." });
    return;
  }
  if (holderName.length < 2) {
    res.status(400).json({ error: "Veuillez indiquer le nom du titulaire du compte." });
    return;
  }

  let destinationMasked = "";
  if (method === "mvola" || method === "airtel_money" || method === "orange_money") {
    const digits = destination.replace(/\D/g, "");
    if (digits.length !== 10) {
      res.status(400).json({ error: "Saisissez un numéro malgache valide à 10 chiffres." });
      return;
    }
    destinationMasked = `${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  } else if (method === "paypal") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination)) {
      res.status(400).json({ error: "Saisissez une adresse e-mail PayPal valide." });
      return;
    }
    const [loc, dom] = destination.split("@");
    destinationMasked = `${loc.slice(0, 2)}***@${dom}`;
  } else {
    const cleaned = destination.replace(/\s+/g, "");
    if (cleaned.length < 8) {
      res.status(400).json({ error: "Saisissez un numéro de compte bancaire / RIB / IBAN valide." });
      return;
    }
    destinationMasked = `${cleaned.slice(0, 4)} •••• ${cleaned.slice(-4)}`;
  }

  payoutConfigStore = {
    method,
    destinationMasked,
    holderName: holderName.slice(0, 80),
    updatedAt: new Date().toISOString(),
  };
  persistServerStore();

  res.json({ config: payoutConfigStore });
});

app.post("/api/payments/withdraw", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    res.status(403).json({
      error: `Retrait réservé à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }
  if (!payoutConfigStore) {
    res.status(400).json({ error: "Enregistrez d'abord un compte de destination (MVola, Banque ou PayPal)." });
    return;
  }
  const totals = computeRevenueTotals();
  if (totals.availableMGA <= 0) {
    res.status(400).json({ error: "Aucun revenu validé disponible à retirer pour le moment." });
    return;
  }

  const labelMap: Record<StoredPayoutConfig["method"], string> = {
    mvola: "MVola",
    airtel_money: "Airtel Money",
    orange_money: "Orange Money",
    carte_bancaire: "Virement Bancaire",
    paypal: "PayPal",
  };

  const record: StoredPayoutRecord = {
    id: crypto.randomUUID(),
    reference: `RET-2026-${crypto.randomInt(100000, 999999)}`,
    methodLabel: labelMap[payoutConfigStore.method],
    destinationMasked: payoutConfigStore.destinationMasked,
    amountMGA: totals.availableMGA,
    amountEUR: totals.availableEUR,
    status: "enregistre_manuel",
    note: "Écriture comptable enregistrée (virement manuel depuis votre téléphone marchand).",
    createdAt: new Date().toISOString(),
  };

  payoutHistoryStore.unshift(record);
  pushServerLog("info", "/api/payments/withdraw", 201, `Sortie comptable ${record.reference} (${record.amountMGA} Ar)`);
  persistServerStore();
  res.status(201).json({
    payout: record,
    totals: computeRevenueTotals(),
  });
});

// 4b. Protected Admin Console Endpoints (Overview, Offers Catalog, Server Logs)
app.get("/api/admin/overview", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    res.status(403).json({
      error: `Accès réservé à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }
  let validatedTransactions = 0;
  let pendingTransactions = 0;
  let rejectedTransactions = 0;
  for (const tx of transactionsStore) {
    if (tx.status === "valide") validatedTransactions += 1;
    else if (tx.status === "refuse") rejectedTransactions += 1;
    else pendingTransactions += 1;
  }
  res.json({
    totals: computeRevenueTotals(),
    totalTransactions: transactionsStore.length,
    validatedTransactions,
    pendingTransactions,
    rejectedTransactions,
    publishedSitesCount: publishedSitesStore.size,
    offers: Object.values(offersCatalog),
    providerStatus: getPaymentProviderStatus(),
    uptimeSec: Math.round(process.uptime()),
  });
});

app.get("/api/admin/logs", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    res.status(403).json({
      error: `Consultation des journaux réservée à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }
  res.json({ logs: serverLogs.slice(0, 100) });
});

app.post("/api/admin/offers", async (req: Request, res: Response) => {
  const isAdmin = await verifyAdminRequest(req);
  if (!isAdmin) {
    res.status(403).json({
      error: `Gestion des offres réservée à l'administrateur (${ADMIN_EMAIL}).`,
    });
    return;
  }
  const body = req.body as {
    id?: string;
    name?: string;
    audience?: string;
    priceMGA?: number;
    creditsPerMonth?: number;
    features?: string[];
  };
  if (
    body.id !== "discovery" &&
    body.id !== "starter" &&
    body.id !== "pro" &&
    body.id !== "studio"
  ) {
    res.status(400).json({ error: "Identifiant d'offre invalide." });
    return;
  }
  const cleanName = typeof body.name === "string" ? body.name.trim().slice(0, 48) : "";
  const cleanAudience = typeof body.audience === "string" ? body.audience.trim().slice(0, 100) : "";
  const priceMGA = Math.round(Number(body.priceMGA));
  const creditsPerMonth = Math.round(Number(body.creditsPerMonth));

  if (cleanName.length < 2) {
    res.status(400).json({ error: "Nom de l'offre invalide (min 2 caractères)." });
    return;
  }
  if (!Number.isFinite(priceMGA) || priceMGA < 1000 || priceMGA > 50_000_000) {
    res.status(400).json({ error: "Prix en Ariary invalide (entre 1 000 Ar et 50 000 000 Ar)." });
    return;
  }
  if (!Number.isFinite(creditsPerMonth) || creditsPerMonth < 10 || creditsPerMonth > 100_000) {
    res.status(400).json({ error: "Nombre de crédits invalide (entre 10 et 100 000)." });
    return;
  }

  const cleanFeatures = Array.isArray(body.features)
    ? body.features
        .filter((f): f is string => typeof f === "string" && f.trim().length > 0)
        .map((f) => f.trim().slice(0, 120))
        .slice(0, 6)
    : offersCatalog[body.id].features;

  offersCatalog[body.id] = {
    id: body.id,
    name: cleanName,
    audience: cleanAudience || offersCatalog[body.id].audience,
    priceMGA,
    priceEUR: Number((priceMGA / 5000).toFixed(2)),
    creditsPerMonth,
    features: cleanFeatures.length > 0 ? cleanFeatures : offersCatalog[body.id].features,
  };

  pushServerLog("info", "/api/admin/offers", 200, `Offre ${body.id} mise à jour (${priceMGA} Ar / ${creditsPerMonth} crédits)`);
  persistServerStore();
  res.json({
    offer: offersCatalog[body.id],
    offers: Object.values(offersCatalog),
  });
});

// 5. Multilingual Audio Transcription Endpoint (gemini-3.5-transcribe)
app.post("/api/audio/transcribe", async (req: Request, res: Response) => {
  try {
    const body = req.body as { base64?: string; mimeType?: string };
    const base64 = typeof body.base64 === "string" ? body.base64.trim() : "";
    const rawMime = typeof body.mimeType === "string" ? body.mimeType.split(";")[0].trim() : "audio/webm";

    const allowedMimes = new Set([
      "audio/webm",
      "audio/ogg",
      "audio/mp4",
      "audio/mpeg",
      "audio/mp3",
      "audio/wav",
    ]);

    if (!base64 || base64.length > 4_500_000) {
      res.status(400).json({ error: "Enregistrement audio absent ou trop volumineux." });
      return;
    }

    const mimeType = allowedMimes.has(rawMime) ? rawMime : "audio/webm";
    const ai = getAiClient();

    const response = await ai.models.generateContent({
      model: "gemini-3.5-transcribe",
      contents: {
        parts: [
          { inlineData: { mimeType, data: base64 } },
          { text: "Transcribe this spoken audio accurately in its original language without commentary." },
        ],
      },
    });

    const text = (response.text ?? "").trim();
    if (!text) {
      res.status(422).json({ error: "Aucune parole détectée dans l'enregistrement." });
      return;
    }

    res.json({ text });
  } catch (error) {
    const formatted = formatGeminiError(error);
    pushServerLog("error", "/api/audio/transcribe", formatted.status, formatted.message);
    persistServerStore();
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 6. Multilingual Text-to-Speech Endpoint (gemini-3.8-flash-lite-tts)
app.post("/api/audio/tts", async (req: Request, res: Response) => {
  try {
    const body = req.body as { text?: string; voiceName?: string };
    const cleanText = typeof body.text === "string" ? body.text.replace(/[`#*]/g, " ").trim().slice(0, 1800) : "";

    if (!cleanText) {
      res.status(400).json({ error: "Aucun texte à lire à voix haute." });
      return;
    }

    const allowedVoices = new Set(["Kore", "Puck", "Charon", "Fenrir", "Zephyr"]);
    const voiceName =
      typeof body.voiceName === "string" && allowedVoices.has(body.voiceName)
        ? body.voiceName
        : "Kore";

    const ai = getAiClient();

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash-lite-tts",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: cleanText,
              speechMetadata: {
                style: "Clear, natural, warm conversational speaker",
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const audioBase64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!audioBase64) {
      res.status(500).json({ error: "Impossible de synthétiser l'audio pour ce texte." });
      return;
    }

    res.json({
      audioBase64,
      mimeType: "audio/wav",
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    pushServerLog("error", "/api/audio/tts", formatted.status, formatted.message);
    persistServerStore();
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 7. Polyvalent AI Tools Endpoint (Translator, Writer/Editor, Code & SQL Assistant)
app.post("/api/tools/run", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      mode?: string;
      text?: string;
      targetLanguage?: string;
      tone?: string;
      task?: string;
    };

    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (text.length < 2 || text.length > 8000) {
      res.status(400).json({ error: "Saisissez entre 2 et 8 000 caractères." });
      return;
    }

    const mode =
      body.mode === "rewrite" || body.mode === "code" ? body.mode : "translate";
    const targetLanguage =
      typeof body.targetLanguage === "string" ? body.targetLanguage.slice(0, 40) : "Français";
    const tone = typeof body.tone === "string" ? body.tone.slice(0, 40) : "Naturel";
    const task = typeof body.task === "string" ? body.task.slice(0, 80) : "Corriger et améliorer";

    const ai = getAiClient();

    let instruction = "";
    let promptText = "";

    if (mode === "translate") {
      instruction =
        "Tu es un traducteur polyglotte expert (incluant le malagasy, le français, l'anglais, l'arabe, le chinois, l'espagnol, etc.). Retourne un JSON strict.";
      promptText = `Traduis fidèlement ce texte vers la langue suivante : ${targetLanguage}. Registre / ton souhaité : ${tone}.\n\nTexte source :\n${text}`;
    } else if (mode === "rewrite") {
      instruction =
        "Tu es un rédacteur et éditeur éditorial polyglotte. Retourne un JSON strict avec le texte final prêt à l'emploi et de brèves notes de amélioration.";
      promptText = `Action demandée : ${task}. Langue de sortie : ${targetLanguage}. Ton : ${tone}.\n\nTexte de départ :\n${text}`;
    } else {
      instruction =
        "Tu es un ingénieur logiciel senior. Analyse, corrige, optimise ou génère le code/SQL/Regex demandé avec des explications claires en français.";
      promptText = `Action : ${task}.\n\nEntrée technique :\n${text}`;
    }

    const response = await generateContentWithFallback(ai, {
      primaryModel: "gemini-3.1-flash-lite",
      fallbackModel: "gemini-4-hydrogen",
      fallbackThinkingLevel: ThinkingLevel.LOW,
      contents: promptText,
      config: {
        systemInstruction: instruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            resultText: { type: Type.STRING },
            detectedLanguage: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
          required: ["resultText", "detectedLanguage", "notes"],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim()) as {
      resultText?: string;
      detectedLanguage?: string;
      notes?: string;
    };

    res.json({
      resultText: parsed.resultText || "",
      detectedLanguage: parsed.detectedLanguage || targetLanguage,
      notes: parsed.notes || "",
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    pushServerLog("error", "/api/tools/run", formatted.status, formatted.message);
    persistServerStore();
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 8. Live Google Internet & People Search Endpoint (googleSearch + urlContext)
app.post("/api/search/web", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      query?: string;
      category?: string;
      location?: string;
      targetUrl?: string;
    };

    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 2 || query.length > 1000) {
      res.status(400).json({ error: "Veuillez saisir une recherche entre 2 et 1000 caractères." });
      return;
    }

    const category =
      body.category === "people" || body.category === "news" ? body.category : "web";
    const location = typeof body.location === "string" ? body.location.trim().slice(0, 80) : "";

    let safeTargetUrl = "";
    if (typeof body.targetUrl === "string" && body.targetUrl.trim()) {
      try {
        const parsed = new URL(body.targetUrl.trim());
        const host = parsed.hostname.toLowerCase();
        const isPrivate =
          host === "localhost" ||
          host === "127.0.0.1" ||
          host.startsWith("10.") ||
          host.startsWith("192.168.") ||
          host.startsWith("169.254.");
        if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !isPrivate) {
          safeTargetUrl = parsed.href;
        } else {
          res.status(400).json({ error: "URL cible non autorisée. Utilisez une adresse http/https publique." });
          return;
        }
      } catch {
        res.status(400).json({ error: "Format d'URL invalide." });
        return;
      }
    }

    const ai = getAiClient();

    const categoryPrompt =
      category === "people"
        ? "Effectue une recherche publique approfondie sur cette personne ou personnalité (parcours professionnel, rôle actuel, entreprises/organisations, réalisations publiques et profils officiels vérifiés sur le web). Respecte strictement la vie privée : ne cite que des informations publiques vérifiables."
        : category === "news"
        ? "Recherche les actualités et publications récentes les plus fiables sur ce sujet, avec dates et faits vérifiés."
        : "Effectue une recherche web complète sur Google pour répondre précisément avec des sources fiables.";

    const locationLine = location ? `\nContexte géographique / pays : ${location}.` : "";
    const urlLine = safeTargetUrl ? `\nAnalyse également le contenu de cette URL : ${safeTargetUrl}` : "";

    const searchToolsConfig = safeTargetUrl
      ? [{ googleSearch: {} }, { urlContext: {} }]
      : [{ googleSearch: {} }];

    const response = await generateContentWithFallback(ai, {
      primaryModel: "gemini-3.1-flash-lite",
      fallbackModel: "gemini-4-hydrogen",
      fallbackThinkingLevel: ThinkingLevel.LOW,
      contents: `${categoryPrompt}${locationLine}${urlLine}\n\nRequête : ${query}`,
      config: {
        systemInstruction:
          "Tu es un moteur de recherche et de synthèse connecté à Google Internet. Réponds en français clair et structuré en Markdown (profil, points clés, liens/sources). Cite uniquement des faits appuyés par les résultats de recherche.",
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        tools: searchToolsConfig,
      },
    });

    const summaryMarkdown = (response.text ?? "").trim();
    const metadata = response.candidates?.[0]?.groundingMetadata;
    const sources = extractSafeGroundingSources(metadata?.groundingChunks);
    const searchQueries = Array.isArray(metadata?.webSearchQueries)
      ? metadata.webSearchQueries.slice(0, 6)
      : [];

    res.json({
      summaryMarkdown: summaryMarkdown || "Aucun résultat pertinent n'a été retourné pour cette requête.",
      sources,
      searchQueries,
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    pushServerLog("error", "/api/search/web", formatted.status, formatted.message);
    persistServerStore();
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 9. Live .kintana Domain Publishing, Private 2€ Domain & Google Play Store (TWA)
app.get("/api/deploy/sites", (_req: Request, res: Response) => {
  const list = Array.from(publishedSitesStore.values()).map((s) => ({
    slug: s.slug,
    kintanaDomain: s.kintanaDomain,
    customDomain: s.customDomain,
    ownerUid: s.ownerUid,
    appName: s.appName,
    description: s.description,
    isPrivateDomain: s.isPrivateDomain,
    playPackageId: s.playPackageId,
    liveUrl: s.liveUrl,
    updatedAt: s.updatedAt,
  }));
  res.json({ sites: list });
});

app.post("/api/deploy/publish", async (req: Request, res: Response) => {
  const verifiedUser = await verifyUserRequest(req);
  if (!verifiedUser) {
    res.status(401).json({
      error: "Veuillez vous inscrire ou vous connecter pour publier votre site sur Kintana AI.",
    });
    return;
  }

  const body = req.body as {
    slug?: string;
    appName?: string;
    description?: string;
    previewHtml?: string;
    customDomain?: string;
    planId?: string;
  };

  const cleanSlug = (typeof body.slug === "string" ? body.slug : "")
    .trim()
    .toLowerCase()
    .replace(/\.kintana$/, "")
    .replace(/[^a-z0-9-]/g, "");

  if (!/^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/.test(cleanSlug)) {
    res.status(400).json({
      error: "Nom de domaine .kintana invalide (2 à 40 caractères : lettres minuscules, chiffres ou tirets, ex. monsite).",
    });
    return;
  }

  const isAdmin = Boolean(
    verifiedUser.emailVerified && verifiedUser.email?.toLowerCase() === ADMIN_EMAIL
  );

  if (cleanSlug === "ehdhd" && !isAdmin) {
    res.status(403).json({
      error: "Le sous-domaine officiel ehdhd.kintana est réservé à la démonstration de la plateforme. Choisissez un nom propre à votre projet (ex. monsite).",
    });
    return;
  }

  const existingSite = publishedSitesStore.get(cleanSlug);
  if (existingSite && existingSite.ownerUid && existingSite.ownerUid !== verifiedUser.uid && !isAdmin) {
    res.status(403).json({
      error: `Le domaine ${cleanSlug}.kintana est déjà réservé par un autre utilisateur.`,
    });
    return;
  }

  const appName = typeof body.appName === "string" ? body.appName.trim().slice(0, 100) : "";
  if (appName.length < 2) {
    res.status(400).json({ error: "Indiquez le nom de l'application ou du site (min. 2 caractères)." });
    return;
  }

  const previewHtml = typeof body.previewHtml === "string" ? body.previewHtml : "";
  if (previewHtml.trim().length < 20 || previewHtml.length > 300_000) {
    res.status(400).json({ error: "Le code HTML du site à publier est manquant ou dépasse la limite autorisée (300 Ko)." });
    return;
  }

  if (/<meta\s+[^>]*http-equiv\s*=\s*["']?refresh["']?/i.test(previewHtml)) {
    res.status(400).json({ error: "Les redirections automatiques via meta refresh ne sont pas autorisées pour des raisons de sécurité." });
    return;
  }

  const customDomain = typeof body.customDomain === "string" ? body.customDomain.trim().toLowerCase() : "";
  const isPaidPlan =
    body.planId === "discovery" ||
    body.planId === "starter" ||
    body.planId === "pro" ||
    body.planId === "studio" ||
    isAdmin;

  if (customDomain) {
    if (!isPaidPlan) {
      res.status(403).json({
        error: "Le domaine privé personnalisé nécessite le forfait Découverte / Premium à 2 € (10 000 Ar).",
        requiresPremium: true,
      });
      return;
    }
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(customDomain)) {
      res.status(400).json({
        error: "Format de domaine privé invalide (ex. monentreprise.mg ou monsite.com).",
      });
      return;
    }
  }

  const playPackageId = `mg.kintana.${cleanSlug.replace(/[^a-z0-9]/g, "") || "app"}`;
  const site: ServerPublishedSite = {
    slug: cleanSlug,
    kintanaDomain: `${cleanSlug}.kintana`,
    ...(customDomain ? { customDomain } : {}),
    ownerUid: verifiedUser.uid,
    appName,
    description: typeof body.description === "string" ? body.description.slice(0, 400) : "",
    previewHtml,
    isPrivateDomain: Boolean(customDomain),
    playPackageId,
    liveUrl: `/site/${cleanSlug}`,
    updatedAt: new Date().toISOString(),
  };

  publishedSitesStore.set(cleanSlug, site);
  pushServerLog("info", "/api/deploy/publish", 201, `Site publié : ${cleanSlug}.kintana par ${verifiedUser.email || verifiedUser.uid}`);
  persistServerStore();
  res.status(201).json({ site });
});

app.get("/site/:slug/manifest.webmanifest", (req: Request, res: Response) => {
  const slug = (req.params.slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const site = publishedSitesStore.get(slug);
  const name = site?.appName || `${slug || "kintana"}.kintana`;
  res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
  res.json({
    name,
    short_name: name.slice(0, 12),
    start_url: `/site/${slug}`,
    scope: `/site/${slug}`,
    display: "standalone",
    background_color: "#0F172A",
    theme_color: "#2563EB",
    icons: [
      { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
});

app.get("/site/:slug", (req: Request, res: Response) => {
  const slug = (req.params.slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const site = publishedSitesStore.get(slug);
  if (!site) {
    res.status(404).setHeader("Content-Type", "text/html; charset=utf-8").send(`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Domaine introuvable</title></head>
<body style="font-family:sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px;">
  <div>
    <h1>${slug || "ce-domaine"}.kintana n'est pas encore publié</h1>
    <p style="color:#94a3b8;">Créez et publiez votre site depuis l'espace Déploiement &amp; Play Store de Kintana AI.</p>
    <a href="/" style="display:inline-block;margin-top:16px;padding:10px 18px;background:#2563eb;color:#fff;border-radius:8px;text-decoration:none;">Retour à Kintana AI</a>
  </div>
</body></html>`);
    return;
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(site.previewHtml);
});

app.get("/.well-known/assetlinks.json", (_req: Request, res: Response) => {
  const pkg = process.env.PLAY_PACKAGE_NAME || "mg.kintana.studio";
  const fp =
    process.env.PLAY_SHA256_FINGERPRINT ||
    "00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00";
  res.json([
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: pkg,
        sha256_cert_fingerprints: [fp],
      },
    },
  ]);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Kintana AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
