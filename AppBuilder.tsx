import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import JSZip from 'jszip';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileDown,
  FolderOpen,
  Globe,
  LayoutGrid,
  Loader2,
  Monitor,
  Rocket,
  Smartphone,
  Trash2,
  Wand2,
} from 'lucide-react';
import { db } from '../firebase';
import type {
  AppFramework,
  ChatPersona,
  GeneratedAppProject,
  ResponseSpeed,
} from '../types/studio';

interface AppBuilderProps {
  credits?: number;
  userUid?: string;
  currentPlanId?: string;
  onConsumeCredit: () => boolean;
  defaultPersona?: ChatPersona;
  defaultSpeed?: ResponseSpeed;
  initialPrompt?: string;
  initialProjectType?: 'website' | 'app';
  onClearInitialPrompt?: () => void;
  onProjectGenerated?: (project: GeneratedAppProject) => void;
  onPublishProject?: (project: GeneratedAppProject) => void;
}

const APP_TEMPLATES: Array<{
  title: string;
  type: 'website' | 'app';
  prompt: string;
}> = [
  {
    title: 'Site Web Vitrine & Entreprise',
    type: 'website',
    prompt:
      'Site web vitrine moderne et responsive pour une agence digitale à Antananarivo avec navigation fluide, section héro, services, tarifs en Ariary et Euro, témoignages clients et formulaire de contact.',
  },
  {
    title: 'Boutique E-Commerce MVola & Ariary',
    type: 'website',
    prompt:
      'Site e-commerce complet en français avec catalogue de produits filtrable par catégorie, fiche produit, panier coulissant avec total en Ariary (Ar) et simulation de commande MVola / Orange Money.',
  },
  {
    title: 'Caisse & Stock Boutique',
    type: 'app',
    prompt:
      'Application de gestion de caisse et inventaire pour une boutique à Antananarivo avec prix en Ariary (Ar), ajout au panier, calcul du rendu monnaie et reçu imprimable.',
  },
  {
    title: 'Calculateur de Devis Freelance',
    type: 'app',
    prompt:
      'Calculateur interactif de devis pour développeur et designer avec sélection de modules, remise en pourcentage, total HT/TTC en Ariary et Euro, et export texte.',
  },
];

const STORAGE_KEY = 'kintana_app_projects_v1';

function rebuildPreviewFromFileEdit(
  proj: GeneratedAppProject,
  editedPath: string,
  newContent: string
): string {
  const lower = editedPath.toLowerCase();
  if (lower.endsWith('.html') || lower === 'index.html') {
    return newContent;
  }
  let html = proj.previewHtml;
  if (lower.endsWith('.css')) {
    const tag = `<style data-kintana-edit="${editedPath}">\n${newContent}\n</style>`;
    const re = new RegExp(
      `<style data-kintana-edit="${editedPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[\\s\\S]*?<\\/style>`,
      'i'
    );
    if (re.test(html)) {
      return html.replace(re, tag);
    }
    return html.includes('</head>') ? html.replace('</head>', `${tag}\n</head>`) : `${tag}\n${html}`;
  }
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
    const safeJs = newContent.replace(/<\/script>/gi, '<\\/script>');
    const tag = `<script data-kintana-edit="${editedPath}">\n${safeJs}\n</script>`;
    const re = new RegExp(
      `<script data-kintana-edit="${editedPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[\\s\\S]*?<\\/script>`,
      'i'
    );
    if (re.test(html)) {
      return html.replace(re, tag);
    }
    return html.includes('</body>') ? html.replace('</body>', `${tag}\n</body>`) : `${html}\n${tag}`;
  }
  return html;
}

export const AppBuilder: React.FC<AppBuilderProps> = ({
  credits = 1,
  userUid,
  currentPlanId,
  onConsumeCredit,
  defaultPersona = 'chatgpt',
  defaultSpeed = 'fast',
  initialPrompt,
  initialProjectType,
  onClearInitialPrompt,
  onProjectGenerated,
  onPublishProject,
}) => {
  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [refinePrompt, setRefinePrompt] = useState('');
  const [projectType, setProjectType] = useState<'website' | 'app'>(initialProjectType ?? 'website');
  const [persona, setPersona] = useState<ChatPersona>(defaultPersona);
  const [speed, setSpeed] = useState<ResponseSpeed>(defaultSpeed);
  const [framework, setFramework] = useState<AppFramework>('html-tailwind');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [savedProjects, setSavedProjects] = useState<GeneratedAppProject[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GeneratedAppProject[];
        if (Array.isArray(parsed)) return parsed.slice(0, 12);
      }
    } catch {
      // Ignore storage read errors
    }
    return [];
  });
  const [project, setProject] = useState<GeneratedAppProject | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [viewportWidth, setViewportWidth] = useState<'desktop' | 'mobile'>('desktop');
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [copiedFile, setCopiedFile] = useState(false);
  const [showcaseFailed, setShowcaseFailed] = useState(false);

  useEffect(() => {
    if (initialProjectType) {
      setProjectType(initialProjectType);
    }
    if (initialPrompt && initialPrompt.trim()) {
      setPrompt(initialPrompt);
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, initialProjectType, onClearInitialPrompt]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedProjects.slice(0, 12)));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedProjects]);

  useEffect(() => {
    if (!userUid) return;
    let active = true;
    const loadRemoteProjects = async () => {
      try {
        const q = query(
          collection(db, 'users', userUid, 'appProjects'),
          where('ownerUid', '==', userUid)
        );
        const snap = await getDocs(q);
        if (!active || snap.empty) return;
        const remote = snap.docs
          .map((d) => {
            const raw = d.data() as Partial<GeneratedAppProject> & { createdAtMs?: number };
            if (!raw.appName || !raw.previewHtml) return null;
            return {
              id: raw.id || d.id,
              appName: raw.appName,
              description: raw.description || '',
              prompt: raw.prompt || '',
              framework: raw.framework === 'react-cdn' ? 'react-cdn' : 'html-tailwind',
              files: Array.isArray(raw.files) ? raw.files : [],
              previewHtml: raw.previewHtml,
              createdAt: typeof raw.createdAtMs === 'number' ? raw.createdAtMs : Date.now(),
            } as GeneratedAppProject;
          })
          .filter((item): item is GeneratedAppProject => item !== null)
          .sort((a, b) => b.createdAt - a.createdAt);

        if (remote.length > 0) {
          setSavedProjects((prev) => {
            const remoteIds = new Set(remote.map((r) => r.id));
            const localOnly = prev.filter((p) => !remoteIds.has(p.id));
            return [...remote, ...localOnly]
              .sort((a, b) => b.createdAt - a.createdAt)
              .slice(0, 12);
          });
        }
      } catch {
        // Optional offline fallback
      }
    };
    void loadRemoteProjects();
    return () => {
      active = false;
    };
  }, [userUid]);

  const persistAppProject = async (proj: GeneratedAppProject) => {
    setSavedProjects((prev) => [proj, ...prev.filter((p) => p.id !== proj.id)].slice(0, 12));
    if (!userUid) return;
    const safeId = proj.id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return;
    try {
      await setDoc(doc(db, 'users', userUid, 'appProjects', safeId), {
        id: safeId,
        ownerUid: userUid,
        appName: proj.appName.slice(0, 100),
        description: (proj.description || '').slice(0, 400),
        prompt: (proj.prompt || '').slice(0, 2000),
        framework: proj.framework,
        previewHtml: proj.previewHtml.slice(0, 250000),
        files: proj.files.slice(0, 12).map((f) => ({
          path: f.path.slice(0, 100),
          language: f.language.slice(0, 32),
          content: f.content.slice(0, 120000),
        })),
        createdAtMs: Math.round(proj.createdAt),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Unverified email or offline falls back cleanly to localStorage
    }
  };

  const handleDeleteSavedProject = (id: string) => {
    setSavedProjects((prev) => prev.filter((p) => p.id !== id));
    if (project?.id === id) {
      setProject(null);
    }
    if (userUid) {
      const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
      if (safeId) {
        void deleteDoc(doc(db, 'users', userUid, 'appProjects', safeId)).catch(() => {});
      }
    }
  };

  const runGeneration = async (targetPrompt: string, isRefinement: boolean) => {
    if (!targetPrompt.trim() || isGenerating) return;

    if (credits <= 0) {
      setErrorMsg('Crédits épuisés. Rechargez votre compte dans Abonnements & Paiement.');
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/apps/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: targetPrompt.trim(),
          framework,
          projectType,
          persona,
          speed,
          planId: currentPlanId,
          currentHtml: isRefinement ? project?.previewHtml : undefined,
        }),
      });

      const data = (await res.json()) as GeneratedAppProject & { error?: string };
      if (!res.ok || !data.previewHtml) {
        throw new Error(data.error || 'Échec de la génération de l’application.');
      }

      // Deduct credit ONLY AFTER successful generation
      onConsumeCredit();
      setProject(data);
      onProjectGenerated?.(data);
      void persistAppProject(data);
      setActiveFileIndex(0);
      setViewMode('preview');
      if (isRefinement) setRefinePrompt('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur réseau inattendue.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleEditActiveFile = (newContent: string) => {
    if (!project) return;
    const currentFile = project.files[activeFileIndex];
    if (!currentFile) return;
    const nextFiles = project.files.map((f, idx) =>
      idx === activeFileIndex ? { ...f, content: newContent } : f
    );
    const nextPreview = rebuildPreviewFromFileEdit(project, currentFile.path, newContent);
    const updatedProject: GeneratedAppProject = {
      ...project,
      files: nextFiles,
      previewHtml: nextPreview,
    };
    setProject(updatedProject);
    onProjectGenerated?.(updatedProject);
    setSavedProjects((prev) =>
      prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
    );
  };

  const handleDownloadSingleFile = () => {
    const file = project?.files[activeFileIndex];
    if (!file) return;
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.path.split('/').pop() || 'code.html';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    if (!project) return;
    const zip = new JSZip();
    for (const file of project.files) {
      zip.file(file.path, file.content);
    }
    if (!project.files.some((f) => f.path === 'index.html')) {
      zip.file('index.html', project.previewHtml);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${project.appName.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'kintana-app'}.zip`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyCode = async () => {
    const file = project?.files[activeFileIndex];
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedFile(true);
      setTimeout(() => setCopiedFile(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const activeFile = project?.files[activeFileIndex];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-[#F8FAFC] p-4 sm:p-6 lg:flex-row lg:gap-6 dark:bg-[#0B0F17]">
      {/* Left: Prompt & Templates */}
      <div className="w-full shrink-0 lg:w-96">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Créateur de Sites Web &amp; Applications
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Décrivez un site web ou une application : ChatGPT, Claude ou Grok génère le code
            complet avec aperçu direct et export ZIP.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runGeneration(prompt, false);
            }}
            className="mt-5 space-y-4"
          >
            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Type de projet
              </span>
              <div className="mt-1.5 flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setProjectType('website')}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    projectType === 'website'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>Site Web</span>
                </button>
                <button
                  type="button"
                  onClick={() => setProjectType('app')}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    projectType === 'app'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Application</span>
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Modèle IA &amp; vitesse
              </span>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'chatgpt', label: 'ChatGPT' },
                    { id: 'claude', label: 'Claude' },
                    { id: 'grok', label: 'Grok' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPersona(m.id)}
                    className={`rounded-lg border py-1.5 text-xs font-medium transition-colors ${
                      persona === m.id
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'fast', label: 'Rapide' },
                    { id: 'balanced', label: 'Équilibré' },
                    { id: 'deep', label: 'Approfondi' },
                  ] as const
                ).map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setSpeed(sp.id)}
                    className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                      speed === sp.id
                        ? 'bg-slate-900 text-white dark:bg-blue-600'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Cahier des charges
              </label>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  projectType === 'website'
                    ? 'Ex. : Crée un site web moderne pour un restaurant malgache avec menu, réservation et galerie…'
                    : 'Ex. : Crée une application de suivi de dépenses mensuelles en Ariary avec graphique et export CSV…'
                }
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Architecture technique
              </span>
              <div className="mt-1.5 flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setFramework('html-tailwind')}
                  className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    framework === 'html-tailwind'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  HTML + Tailwind
                </button>
                <button
                  type="button"
                  onClick={() => setFramework('react-cdn')}
                  className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    framework === 'react-cdn'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  React 18 + Tailwind
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isGenerating || !prompt.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Génération du code…</span>
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4" />
                  <span>
                    {projectType === 'website'
                      ? 'Fabriquer le site web'
                      : 'Fabriquer l’application'}
                  </span>
                </>
              )}
            </button>
          </form>

          {/* Refinement input when a project exists */}
          {project && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runGeneration(refinePrompt, true);
              }}
              className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800"
            >
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Améliorer le projet actuel
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  type="text"
                  value={refinePrompt}
                  onChange={(e) => setRefinePrompt(e.target.value)}
                  placeholder="Ex. : Ajoute un mode sombre et un bouton imprimer"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={isGenerating || !refinePrompt.trim()}
                  className="shrink-0 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-700 dark:hover:bg-slate-600"
                >
                  Appliquer
                </button>
              </div>
            </form>
          )}

          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Modèles prêts à générer
            </span>
            <div className="mt-2 space-y-1.5">
              {APP_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.title}
                  type="button"
                  onClick={() => {
                    setProjectType(tpl.type);
                    setPrompt(tpl.prompt);
                  }}
                  className="block w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800/70"
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                    <span>{tpl.title}</span>
                    <span className="text-[10px] text-blue-600 dark:text-blue-400">
                      {tpl.type === 'website' ? 'Site Web' : 'App'}
                    </span>
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {tpl.prompt}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {savedProjects.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Projets sauvegardés ({savedProjects.length})</span>
              </div>
              <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto">
                {savedProjects.map((sp) => (
                  <div
                    key={sp.id}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                      project?.id === sp.id
                        ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200'
                        : 'hover:bg-slate-100 text-slate-700 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setProject(sp);
                        onProjectGenerated?.(sp);
                        setActiveFileIndex(0);
                        setViewMode('preview');
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-medium">{sp.appName}</div>
                      <div className="truncate text-[10px] text-slate-400">
                        {new Date(sp.createdAt).toLocaleDateString('fr-FR')} · {sp.files.length} fichier(s)
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedProject(sp.id)}
                      aria-label="Supprimer le projet"
                      className="rounded p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Live Preview / Code Inspector */}
      <div className="mt-6 flex min-w-0 flex-1 flex-col lg:mt-0">
        <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-[#111827]">
          {project ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <div className="min-w-0">
                  <h2 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {project.appName}
                  </h2>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {project.description}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {/* View mode tabs */}
                  <div className="flex items-center rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setViewMode('preview')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        viewMode === 'preview'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Aperçu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('code')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        viewMode === 'code'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      <span>Code</span>
                    </button>
                  </div>

                  {viewMode === 'preview' && (
                    <div className="hidden items-center rounded-lg bg-slate-100 p-1 sm:flex dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setViewportWidth('desktop')}
                        title="Vue ordinateur"
                        className={`rounded-md p-1.5 transition-colors ${
                          viewportWidth === 'desktop'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                            : 'text-slate-500'
                        }`}
                      >
                        <Monitor className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewportWidth('mobile')}
                        title="Vue mobile"
                        className={`rounded-md p-1.5 transition-colors ${
                          viewportWidth === 'mobile'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                            : 'text-slate-500'
                        }`}
                      >
                        <Smartphone className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {onPublishProject && (
                    <button
                      type="button"
                      onClick={() => onPublishProject(project)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                    >
                      <Rocket className="h-3.5 w-3.5" />
                      <span>Publier .kintana</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleDownloadZip}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Exporter (.zip)</span>
                  </button>
                </div>
              </div>

              {viewMode === 'preview' ? (
                <div className="flex flex-1 items-center justify-center bg-slate-100 p-3 dark:bg-[#070A10]">
                  <iframe
                    title={project.appName}
                    sandbox="allow-scripts allow-forms allow-modals"
                    srcDoc={project.previewHtml}
                    className={`h-[560px] rounded-lg border border-slate-200 bg-white shadow-sm transition-all dark:border-slate-800 ${
                      viewportWidth === 'mobile' ? 'w-[375px]' : 'w-full'
                    }`}
                  />
                </div>
              ) : (
                <div className="flex flex-1 flex-col bg-[#0A0F1A] text-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-2">
                    <div className="flex items-center gap-1.5 overflow-x-auto">
                      {project.files.map((file, idx) => (
                        <button
                          key={file.path}
                          type="button"
                          onClick={() => setActiveFileIndex(idx)}
                          className={`rounded-md px-3 py-1 font-mono text-xs transition-colors whitespace-nowrap ${
                            idx === activeFileIndex
                              ? 'bg-slate-800 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {file.path}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="hidden sm:inline text-[11px] text-slate-400">
                        Éditeur direct (synchronisé à l’aperçu)
                      </span>
                      <button
                        type="button"
                        onClick={handleDownloadSingleFile}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white whitespace-nowrap"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        <span>Télécharger fichier</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white whitespace-nowrap"
                      >
                        {copiedFile ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Copié</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copier</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <textarea
                    aria-label="Éditeur de code source"
                    value={activeFile?.content ?? ''}
                    onChange={(e) => handleEditActiveFile(e.target.value)}
                    spellCheck={false}
                    className="h-[520px] w-full flex-1 resize-none bg-[#0A0F1A] p-4 font-mono text-xs leading-relaxed text-slate-200 focus:outline-none"
                  />
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                {!showcaseFailed ? (
                  <img
                    src="/src/assets/images/studio_app_showcase_1795965827050.jpg"
                    alt="Espace de conception d'applications web"
                    referrerPolicy="no-referrer"
                    onError={() => setShowcaseFailed(true)}
                    className="aspect-[4/3] w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-[4/3] w-full items-center justify-center bg-slate-100 dark:bg-slate-800">
                    <LayoutGrid className="h-10 w-10 text-slate-400" />
                  </div>
                )}
              </div>
              <h2 className="mt-5 font-display text-lg font-semibold text-slate-900 dark:text-white">
                Votre aperçu interactif apparaîtra ici
              </h2>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Saisissez un besoin à gauche ou cliquez sur un modèle pour générer une application
                complète exécutable dans l’instant.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
