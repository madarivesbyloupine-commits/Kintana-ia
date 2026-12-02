import React, { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileEdit,
  Globe,
  Languages,
  Loader2,
  Mic,
  Newspaper,
  Search,
  Square,
  UserSearch,
  Volume2,
} from 'lucide-react';

interface AIToolsWorkspaceProps {
  credits?: number;
  onConsumeCredit: () => boolean;
}

type ToolMode = 'search' | 'translate' | 'rewrite' | 'code';
type SearchCategory = 'people' | 'web' | 'news';

interface SearchSourceItem {
  title: string;
  uri: string;
  hostname: string;
}

const TARGET_LANGUAGES = [
  'Malagasy',
  'Français',
  'English',
  'Español',
  'العربية (Arabe)',
  '中文 (Chinois)',
  'Deutsch',
  'Português',
  'Italiano',
  '日本語 (Japonais)',
  '한국어 (Coréen)',
  'Русский (Russe)',
];

const REWRITE_TASKS = [
  'Corriger l’orthographe et améliorer le style',
  'Transformer en e-mail professionnel',
  'Résumer en 5 points clés',
  'Rédiger une publication LinkedIn / Facebook',
];

const CODE_TASKS = [
  'Expliquer et corriger les bugs',
  'Optimiser les performances et la sécurité',
  'Générer une requête SQL ou Expression Régulière',
  'Convertir en TypeScript propre',
];

const QUICK_SEARCHES: Array<{ category: SearchCategory; label: string; query: string }> = [
  {
    category: 'people',
    label: 'Profil public · Hassanein Hiridjee',
    query: 'Hassanein Hiridjee Axian Group parcours et activités',
  },
  {
    category: 'people',
    label: 'Profil public · Demis Hassabis',
    query: 'Demis Hassabis Google DeepMind réalisations récentes',
  },
  {
    category: 'web',
    label: 'Fintech & Mobile Money à Madagascar',
    query: 'MVola Yas Madagascar Airtel Money Orange Money services récents',
  },
];

export const AIToolsWorkspace: React.FC<AIToolsWorkspaceProps> = ({
  credits = 1,
  onConsumeCredit,
}) => {
  const [mode, setMode] = useState<ToolMode>('search');

  // Search state
  const [searchCategory, setSearchCategory] = useState<SearchCategory>('people');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLocation, setSearchLocation] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [searchResult, setSearchResult] = useState<{
    summaryMarkdown: string;
    sources: SearchSourceItem[];
    searchQueries: string[];
  } | null>(null);

  // Text/Code tools state
  const [inputText, setInputText] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('Malagasy');
  const [tone, setTone] = useState('Naturel & Professionnel');
  const [rewriteTask, setRewriteTask] = useState(REWRITE_TASKS[0]);
  const [codeTask, setCodeTask] = useState(CODE_TASKS[0]);

  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    resultText: string;
    detectedLanguage: string;
    notes: string;
  } | null>(null);

  const [copied, setCopied] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingTts, setIsLoadingTts] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const runSearch = async (overrideQuery?: string, overrideCategory?: SearchCategory) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q || isRunning) return;

    if (credits <= 0) {
      setErrorMsg('Crédits épuisés. Rechargez votre forfait dans Abonnements & Paiement.');
      return;
    }

    setErrorMsg(null);
    setIsRunning(true);
    if (overrideQuery) setSearchQuery(overrideQuery);
    if (overrideCategory) setSearchCategory(overrideCategory);

    try {
      const res = await fetch('/api/search/web', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          category: overrideCategory ?? searchCategory,
          location: searchLocation.trim() || undefined,
          targetUrl: targetUrl.trim() || undefined,
        }),
      });

      const data = (await res.json()) as {
        summaryMarkdown?: string;
        sources?: SearchSourceItem[];
        searchQueries?: string[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'Erreur lors de la recherche Google.');
      }

      onConsumeCredit();
      setSearchResult({
        summaryMarkdown: data.summaryMarkdown || '',
        sources: Array.isArray(data.sources) ? data.sources : [],
        searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries : [],
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur réseau inattendue.');
    } finally {
      setIsRunning(false);
    }
  };

  const handleRunTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'search') {
      await runSearch();
      return;
    }

    if (!inputText.trim() || isRunning) return;

    if (credits <= 0) {
      setErrorMsg('Crédits épuisés. Rechargez votre forfait dans Abonnements & Paiement.');
      return;
    }

    setErrorMsg(null);
    setIsRunning(true);

    try {
      const res = await fetch('/api/tools/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          text: inputText.trim(),
          targetLanguage,
          tone,
          task: mode === 'rewrite' ? rewriteTask : codeTask,
        }),
      });

      const data = (await res.json()) as {
        resultText?: string;
        detectedLanguage?: string;
        notes?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'Erreur lors du traitement.');
      }

      onConsumeCredit();
      setResult({
        resultText: data.resultText || '',
        detectedLanguage: data.detectedLanguage || targetLanguage,
        notes: data.notes || '',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur réseau inattendue.');
    } finally {
      setIsRunning(false);
    }
  };

  const toggleMic = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Microphone non pris en charge par ce navigateur.');
      return;
    }
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size === 0) return;

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const r = typeof reader.result === 'string' ? reader.result : '';
              resolve(r.split(',')[1] ?? '');
            };
            reader.onerror = () => reject(new Error('Lecture audio impossible.'));
            reader.readAsDataURL(blob);
          });

          const res = await fetch('/api/audio/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ base64, mimeType }),
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok || !data.text) {
            throw new Error(data.error || 'Transcription impossible.');
          }
          if (mode === 'search') {
            setSearchQuery((prev) => (prev ? `${prev} ${data.text}` : data.text!));
          } else {
            setInputText((prev) => (prev ? `${prev} ${data.text}` : data.text!));
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur audio.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMsg('Accès au microphone refusé.');
    }
  };

  const handleSpeakText = async (textToRead: string) => {
    if (!textToRead) return;
    if (isSpeaking && audioRef.current) {
      audioRef.current.pause();
      setIsSpeaking(false);
      return;
    }

    setIsLoadingTts(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textToRead, voiceName: 'Zephyr' }),
      });
      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Synthèse vocale indisponible.');
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audioRef.current = audio;
      setIsSpeaking(true);
      audio.onended = () => setIsSpeaking(false);
      await audio.play();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la lecture.');
      setIsSpeaking(false);
    } finally {
      setIsLoadingTts(false);
    }
  };

  const handleCopy = async (textToCopy: string) => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F8FAFC] p-4 sm:p-6 lg:p-8 dark:bg-[#0B0F17]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Recherche Google &amp; Outils IA
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Recherchez des personnes, entreprises et pages web sur Google Internet, traduisez avec
              la voix ou optimisez vos textes et codes.
            </p>
          </div>

          {/* Segmented tool tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('search');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'search'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span>Recherche Web &amp; Personnes</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('translate');
                setResult(null);
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'translate'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Languages className="h-3.5 w-3.5" />
              <span>Traducteur</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('rewrite');
                setResult(null);
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'rewrite'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FileEdit className="h-3.5 w-3.5" />
              <span>Rédacteur Pro</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('code');
                setResult(null);
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'code'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Code &amp; SQL</span>
            </button>
          </div>
        </div>

        {mode === 'search' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Search Form */}
            <div className="lg:col-span-5">
              <form
                onSubmit={handleRunTool}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#111827]"
              >
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Type de recherche Google Internet
                  </span>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSearchCategory('people')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                        searchCategory === 'people'
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300'
                      }`}
                    >
                      <UserSearch className="h-3.5 w-3.5 shrink-0" />
                      <span>Personnes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSearchCategory('web')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                        searchCategory === 'web'
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300'
                      }`}
                    >
                      <Globe className="h-3.5 w-3.5 shrink-0" />
                      <span>Web</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSearchCategory('news')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                        searchCategory === 'news'
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300'
                      }`}
                    >
                      <Newspaper className="h-3.5 w-3.5 shrink-0" />
                      <span>Actualités</span>
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      {searchCategory === 'people'
                        ? 'Nom de la personne, rôle ou entreprise'
                        : 'Requête Google Internet'}
                    </label>
                    <button
                      type="button"
                      onClick={toggleMic}
                      disabled={isTranscribing}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${
                        isRecording
                          ? 'bg-rose-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isTranscribing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isRecording ? (
                        <Square className="h-3 w-3" />
                      ) : (
                        <Mic className="h-3.5 w-3.5" />
                      )}
                      <span>{isRecording ? 'Stop' : 'Voix'}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      searchCategory === 'people'
                        ? 'Ex. : Nom Prénom, dirigeant ou créateur à Madagascar'
                        : 'Ex. : Cours Ariary Euro aujourd’hui ou actualités tech'
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Pays / Ville (optionnel)
                    </label>
                    <input
                      type="text"
                      value={searchLocation}
                      onChange={(e) => setSearchLocation(e.target.value)}
                      placeholder="Ex. : Madagascar, France"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Site ou URL à analyser (optionnel)
                    </label>
                    <input
                      type="url"
                      value={targetUrl}
                      onChange={(e) => setTargetUrl(e.target.value)}
                      placeholder="https://exemple.com"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isRunning || !searchQuery.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Recherche sur Google…</span>
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4" />
                      <span>Rechercher sur Internet</span>
                    </>
                  )}
                </button>

                <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Recherches rapides
                  </span>
                  <div className="mt-2 space-y-1.5">
                    {QUICK_SEARCHES.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => runSearch(item.query, item.category)}
                        className="block w-full rounded-lg px-2.5 py-2 text-left text-xs text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {item.label}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">{item.query}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </form>
            </div>

            {/* Search Results & Verified Links */}
            <div className="lg:col-span-7">
              <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#111827]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Synthèse &amp; Liens Google vérifiés
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {searchResult
                        ? `${searchResult.sources.length} sources web trouvées`
                        : 'Résultats en direct depuis Google Search'}
                    </p>
                  </div>

                  {searchResult && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSpeakText(searchResult.summaryMarkdown)}
                        disabled={isLoadingTts}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {isLoadingTts ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isSpeaking ? (
                          <Square className="h-3 w-3 text-rose-600" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                        <span>{isSpeaking ? 'Arrêter' : 'Écouter'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy(searchResult.summaryMarkdown)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {copied ? (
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
                    </div>
                  )}
                </div>

                {searchResult ? (
                  <div className="mt-4 space-y-5">
                    <div className="prose prose-sm max-w-none prose-slate dark:prose-invert">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {searchResult.summaryMarkdown}
                      </ReactMarkdown>
                    </div>

                    {searchResult.sources.length > 0 && (
                      <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                        <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Pages &amp; profils sources ({searchResult.sources.length})
                        </h3>
                        <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                          {searchResult.sources.map((src) => (
                            <li key={src.uri} className="py-2">
                              <a
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-blue-600 group-hover:underline dark:text-blue-400">
                                    {src.title}
                                  </div>
                                  <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    {src.hostname}
                                  </div>
                                </div>
                                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-blue-600" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex min-h-[280px] flex-col items-center justify-center text-center">
                    <p className="max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      Saisissez le nom d’une personne publique, d’une entreprise ou un sujet pour
                      interroger Google Internet en temps réel et obtenir les liens officiels.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Input Panel */}
            <form
              onSubmit={handleRunTool}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]"
            >
              <div className="space-y-4">
                {mode === 'translate' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Traduire vers
                      </label>
                      <select
                        value={targetLanguage}
                        onChange={(e) => setTargetLanguage(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {TARGET_LANGUAGES.map((lang) => (
                          <option key={lang} value={lang}>
                            {lang}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Registre
                      </label>
                      <select
                        value={tone}
                        onChange={(e) => setTone(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <option value="Naturel & Professionnel">Naturel &amp; Professionnel</option>
                        <option value="Courant / Conversationnel">Courant / Conversationnel</option>
                        <option value="Soutenu / Littéraire">Soutenu / Littéraire</option>
                      </select>
                    </div>
                  </div>
                )}

                {mode === 'rewrite' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Action éditoriale
                      </label>
                      <select
                        value={rewriteTask}
                        onChange={(e) => setRewriteTask(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {REWRITE_TASKS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Langue de sortie
                      </label>
                      <select
                        value={targetLanguage}
                        onChange={(e) => setTargetLanguage(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {TARGET_LANGUAGES.map((lang) => (
                          <option key={lang} value={lang}>
                            {lang}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {mode === 'code' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Opération technique
                    </label>
                    <select
                      value={codeTask}
                      onChange={(e) => setCodeTask(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {CODE_TASKS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      {mode === 'code' ? 'Code, erreur ou demande SQL/Regex' : 'Texte ou dictée vocale'}
                    </label>
                    {mode !== 'code' && (
                      <button
                        type="button"
                        onClick={toggleMic}
                        disabled={isTranscribing}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          isRecording
                            ? 'bg-rose-600 text-white'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isTranscribing ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Transcription…</span>
                          </>
                        ) : isRecording ? (
                          <>
                            <Square className="h-3 w-3" />
                            <span>Arrêter</span>
                          </>
                        ) : (
                          <>
                            <Mic className="h-3.5 w-3.5" />
                            <span>Dicter</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <textarea
                    rows={8}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder={
                      mode === 'translate'
                        ? 'Saisissez ou dictez un texte dans n’importe quelle langue…'
                        : mode === 'rewrite'
                        ? 'Collez votre brouillon d’e-mail, texte ou présentation…'
                        : 'Collez votre extrait de code, message d’erreur ou décrivez la requête souhaitée…'
                    }
                    className={`mt-1.5 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white ${
                      mode === 'code' ? 'font-mono text-xs' : ''
                    }`}
                  />
                </div>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                    {errorMsg}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={isRunning || !inputText.trim()}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Traitement en cours…</span>
                  </>
                ) : (
                  <span>
                    {mode === 'translate'
                      ? 'Traduire'
                      : mode === 'rewrite'
                      ? 'Améliorer le texte'
                      : 'Analyser & Générer'}
                  </span>
                )}
              </button>
            </form>

            {/* Output Panel */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      Résultat
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {result ? `Langue : ${result.detectedLanguage}` : 'En attente de votre texte'}
                    </p>
                  </div>

                  {result && (
                    <div className="flex items-center gap-2">
                      {mode !== 'code' && (
                        <button
                          type="button"
                          onClick={() => handleSpeakText(result.resultText)}
                          disabled={isLoadingTts}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {isLoadingTts ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : isSpeaking ? (
                            <Square className="h-3 w-3 text-rose-600" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" />
                          )}
                          <span>{isSpeaking ? 'Arrêter' : 'Écouter'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCopy(result.resultText)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {copied ? (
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
                    </div>
                  )}
                </div>

                {result ? (
                  <div className="mt-4 space-y-4">
                    <div
                      className={`min-h-[180px] whitespace-pre-wrap rounded-lg border border-slate-100 bg-[#F8FAFC] p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-200 ${
                        mode === 'code' ? 'font-mono text-xs' : ''
                      }`}
                    >
                      {result.resultText}
                    </div>
                    {result.notes && (
                      <div className="border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-400">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          Note :{' '}
                        </span>
                        {result.notes}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex min-h-[240px] flex-col items-center justify-center text-center">
                    <p className="max-w-xs text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      Traductions instantanées avec synthèse vocale, réécriture de courriels ou
                      assistance technique apparaîtront ici.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
