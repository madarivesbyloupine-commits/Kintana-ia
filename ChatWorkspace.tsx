import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  AudioLines,
  Check,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  History,
  ImagePlus,
  Loader2,
  Mic,
  Pencil,
  Plus,
  Search,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Video,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  FREE_CHAT_QUOTA_PER_12H,
  FREE_CHAT_WINDOW_MS,
  formatChatResetCountdown,
  getAIEngineTier,
  type AIEngineTier,
  type ChatAttachment,
  type ChatLanguage,
  type ChatMessage,
  type ChatPersona,
  type ChatThread,
  type DevicePermissions,
  type GroundingSource,
  type ResponseSpeed,
  type UserAccountProfile,
  type WebSearchMode,
  type WorkspaceModule,
} from '../types/studio';

interface ChatWorkspaceProps {
  threads: ChatThread[];
  activeThreadId: string;
  onSelectThread: (id: string) => void;
  onNewThread: (persona?: ChatPersona) => void;
  onRenameThread: (id: string, title: string) => void;
  onDeleteThread: (id: string) => void;
  onUpdateThread: (thread: ChatThread) => void;
  onConsumeChatTurn: () => boolean;
  currentPlanId: UserAccountProfile['planId'];
  freeDiscussionsUsed: number;
  freeWindowStartedAtMs: number;
  onNavigate?: (
    module: WorkspaceModule,
    billingTab?: 'upgrade' | 'revenues',
    handoff?: { prompt?: string; projectType?: 'website' | 'app' }
  ) => void;
  responseSpeed: ResponseSpeed;
  onChangeSpeed: (speed: ResponseSpeed) => void;
  defaultWebSearchMode: WebSearchMode;
  autoSpeakReplies: boolean;
  onOpenSettings: () => void;
  devicePermissions: DevicePermissions;
  onUpdateDevicePermissions: (next: DevicePermissions) => void;
}

const PERSONAS: Array<{
  id: ChatPersona;
  name: string;
  tagline: string;
  placeholder: string;
}> = [
  {
    id: 'chatgpt',
    name: 'Style ChatGPT',
    tagline: 'Polyvalent · Plans structurés & code rapide',
    placeholder: 'Posez une question dans n’importe quelle langue…',
  },
  {
    id: 'claude',
    name: 'Style Claude',
    tagline: 'Analytique · Rédaction fine & architecture',
    placeholder: 'Partagez un document, une idée ou un texte dans la langue de votre choix…',
  },
  {
    id: 'grok',
    name: 'Style Grok',
    tagline: 'Direct · Réponses vives & sans détour',
    placeholder: 'Allez droit au but : stratégie, veille tech ou diagnostic…',
  },
];

const LANGUAGES: Array<{ id: ChatLanguage; label: string }> = [
  { id: 'auto', label: 'Langue automatique' },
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

const STARTER_PROMPTS: Array<{
  persona: ChatPersona;
  language: ChatLanguage;
  title: string;
  prompt: string;
}> = [
  {
    persona: 'chatgpt',
    language: 'mg',
    title: 'Fanolorana tetikasa amin’ny teny malagasy',
    prompt:
      'Manorata drafitra fohy sy mazava hanombohana fivarotana an-tserasera eto Antananarivo miaraka amin’ny MVola sy Orange Money.',
  },
  {
    persona: 'claude',
    language: 'fr',
    title: 'Rédiger une proposition commerciale B2B',
    prompt:
      'Rédige une proposition commerciale structurée et persuasive en français pour vendre une solution de gestion digitale à une PME.',
  },
  {
    persona: 'grok',
    language: 'en',
    title: 'Compare modern backend architectures',
    prompt:
      'Give a sharp, no-fluff comparison between REST, GraphQL, and tRPC for a two-developer SaaS product.',
  },
];

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  threads,
  activeThreadId,
  onSelectThread,
  onNewThread,
  onRenameThread,
  onDeleteThread,
  onUpdateThread,
  onConsumeChatTurn,
  currentPlanId,
  freeDiscussionsUsed,
  freeWindowStartedAtMs,
  onNavigate,
  responseSpeed,
  onChangeSpeed,
  defaultWebSearchMode,
  autoSpeakReplies,
  onOpenSettings,
  devicePermissions,
  onUpdateDevicePermissions,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const isUnlimitedChat = currentPlanId !== 'free';
  const windowElapsedMs =
    freeWindowStartedAtMs > 0 ? Math.max(0, nowMs - freeWindowStartedAtMs) : 0;
  const windowExpired =
    freeWindowStartedAtMs > 0 && windowElapsedMs >= FREE_CHAT_WINDOW_MS;
  const effectiveUsed = windowExpired ? 0 : freeDiscussionsUsed;
  const isFreeCooldownReached =
    !isUnlimitedChat &&
    freeWindowStartedAtMs > 0 &&
    !windowExpired &&
    effectiveUsed >= FREE_CHAT_QUOTA_PER_12H;
  const cooldownRemainingMs =
    freeWindowStartedAtMs > 0 && !windowExpired
      ? Math.max(0, FREE_CHAT_WINDOW_MS - windowElapsedMs)
      : 0;
  const resetCountdownLabel = formatChatResetCountdown(
    cooldownRemainingMs || FREE_CHAT_WINDOW_MS
  );
  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];
  const [input, setInput] = useState('');
  const [threadSearch, setThreadSearch] = useState('');
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [webSearchMode, setWebSearchMode] = useState<WebSearchMode>(defaultWebSearchMode);
  const [showModeMenu, setShowModeMenu] = useState(false);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showMobileHistory, setShowMobileHistory] = useState(false);
  const [pendingMicMode, setPendingMicMode] = useState<'dictate' | 'talk' | null>(null);

  // Voice recording & TTS state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'dictate' | 'talk'>('dictate');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [loadingTtsId, setLoadingTtsId] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const recordingModeRef = useRef<'dictate' | 'talk'>('dictate');

  const currentPersona = activeThread?.persona ?? 'chatgpt';
  const currentLanguage = activeThread?.language ?? 'auto';
  const personaMeta = PERSONAS.find((p) => p.id === currentPersona) ?? PERSONAS[0];
  const activeTier = getAIEngineTier(currentPlanId);
  const speedLabel =
    responseSpeed === 'fast'
      ? 'Rapide'
      : responseSpeed === 'balanced'
      ? 'Équilibré'
      : 'Approfondi';

  useEffect(() => {
    setWebSearchMode(defaultWebSearchMode);
  }, [defaultWebSearchMode]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, isStreaming]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const startRenaming = (id: string, currentTitle: string) => {
    setRenamingThreadId(id);
    setRenameDraft(currentTitle);
  };

  const commitRename = () => {
    if (renamingThreadId && renameDraft.trim()) {
      onRenameThread(renamingThreadId, renameDraft.trim());
    }
    setRenamingThreadId(null);
    setRenameDraft('');
  };

  const handlePersonaSwitch = (persona: ChatPersona) => {
    if (!activeThread || isStreaming) return;
    onUpdateThread({
      ...activeThread,
      persona,
      updatedAt: Date.now(),
    });
  };

  const handleLanguageSwitch = (language: ChatLanguage) => {
    if (!activeThread || isStreaming) return;
    onUpdateThread({
      ...activeThread,
      language,
      updatedAt: Date.now(),
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Seules les images (PNG, JPEG, WebP) sont acceptées en pièce jointe.');
      return;
    }
    if (file.size > 2.5 * 1024 * 1024) {
      setErrorMessage('Image trop volumineuse (maximum 2,5 Mo).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.split(',')[1] ?? '';
      if (base64) {
        setAttachment({ name: file.name, mimeType: file.type, base64 });
        setErrorMessage(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleVoiceRecording = async (
    mode: 'dictate' | 'talk' = 'dictate',
    skipConsentCheck = false
  ) => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    if (!skipConsentCheck && !devicePermissions.microphoneAccepted && !devicePermissions.phoneAccessAccepted) {
      setPendingMicMode(mode);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMessage('L’enregistrement audio n’est pas pris en charge par ce navigateur.');
      return;
    }

    recordingModeRef.current = mode;
    setRecordingMode(mode);
    setErrorMessage(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size === 0) return;

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const res = typeof reader.result === 'string' ? reader.result : '';
              resolve(res.split(',')[1] ?? '');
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
            throw new Error(data.error || 'Transcription vocale impossible.');
          }

          const transcribed = data.text.trim();
          if (recordingModeRef.current === 'talk' && transcribed) {
            setIsTranscribing(false);
            await sendMessage(transcribed, undefined, undefined, { autoSpeak: true });
            return;
          }

          setInput((prev) => (prev ? `${prev} ${transcribed}` : transcribed));
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Erreur de transcription vocale.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMessage('Accès au microphone refusé. Autorisez le micro pour parler.');
    }
  };

  const handleSpeakMessage = async (msgId: string, text: string) => {
    if (speakingMessageId === msgId && audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      setSpeakingMessageId(null);
      return;
    }

    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      setSpeakingMessageId(null);
    }

    setLoadingTtsId(msgId);
    setErrorMessage(null);

    try {
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName: 'Kore' }),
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
      audioPlayerRef.current = audio;
      setSpeakingMessageId(msgId);
      audio.onended = () => setSpeakingMessageId(null);
      audio.onerror = () => {
        setSpeakingMessageId(null);
        setErrorMessage('Impossible de lire l’audio généré.');
      };
      await audio.play();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erreur de lecture vocale.');
      setSpeakingMessageId(null);
    } finally {
      setLoadingTtsId(null);
    }
  };

  const sendMessage = async (
    overrideText?: string,
    overridePersona?: ChatPersona,
    overrideLanguage?: ChatLanguage,
    options?: { forceWebSearch?: boolean; autoSpeak?: boolean }
  ) => {
    const text = (overrideText ?? input).trim();
    if (!text || isStreaming || !activeThread) return;

    if (!onConsumeChatTurn()) {
      setErrorMessage(
        `Limite du cycle gratuit (12 h) atteinte. Réinitialisation automatique dans ${resetCountdownLabel}, ou passez à l’offre Premium (dès 2 € / 10 000 Ar) pour discuter en illimité.`
      );
      return;
    }

    setErrorMessage(null);
    const chosenPersona = overridePersona ?? activeThread.persona;
    const chosenLanguage = overrideLanguage ?? activeThread.language ?? 'auto';
    const effectiveSearchMode: WebSearchMode = options?.forceWebSearch ? 'always' : webSearchMode;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text,
      createdAt: Date.now(),
      attachmentName: attachment?.name,
    };

    const assistantMsgId = crypto.randomUUID();
    const currentTier = getAIEngineTier(currentPlanId);
    const initialAssistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'model',
      text: '',
      persona: chosenPersona,
      createdAt: Date.now(),
      webGrounded: effectiveSearchMode === 'always',
      aiTier: {
        name: currentTier.name,
        modelName: currentTier.modelName,
        modelLabel: currentTier.modelLabel,
        powerLevel: currentTier.powerLevel,
        thinkingLevel: currentTier.thinkingLevel,
      },
    };

    const nextTitle =
      activeThread.messages.length === 0
        ? text.slice(0, 42) + (text.length > 42 ? '…' : '')
        : activeThread.title;

    let currentMessages = [...activeThread.messages, userMsg, initialAssistantMsg];
    onUpdateThread({
      ...activeThread,
      title: nextTitle,
      persona: chosenPersona,
      language: chosenLanguage,
      messages: currentMessages,
      updatedAt: Date.now(),
    });

    const sentAttachment = attachment;
    if (!overrideText) setInput('');
    setAttachment(null);
    setIsStreaming(true);

    let accumulatedText = '';
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          persona: chosenPersona,
          language: chosenLanguage,
          speed: responseSpeed,
          webSearchMode: effectiveSearchMode,
          planId: currentPlanId,
          freeDiscussionsUsed: effectiveUsed,
          freeWindowStartedAtMs,
          messages: [...activeThread.messages, userMsg].map((m) => ({
            role: m.role,
            text: m.text,
          })),
          attachment: sentAttachment,
        }),
      });

      if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || `Erreur serveur (${response.status})`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Flux de réponse indisponible.');
      }

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n\n');
        buffer = lines.pop() ?? '';

        for (const block of lines) {
          const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
          if (!dataLine) continue;

          const jsonStr = dataLine.slice(6);
          const payload = JSON.parse(jsonStr) as {
            delta?: string;
            webUsed?: boolean;
            sources?: GroundingSource[];
            searchQueries?: string[];
            aiTier?: {
              name: string;
              modelName: string;
              modelLabel: string;
              powerLevel: number;
              thinkingLevel: string;
            };
            done?: boolean;
            error?: string;
          };

          if (payload.error) {
            throw new Error(payload.error);
          }

          if (payload.aiTier) {
            currentMessages = currentMessages.map((m) =>
              m.id === assistantMsgId ? { ...m, aiTier: payload.aiTier } : m
            );
            onUpdateThread({
              ...activeThread,
              title: nextTitle,
              persona: chosenPersona,
              language: chosenLanguage,
              messages: currentMessages,
              updatedAt: Date.now(),
            });
          }

          if (typeof payload.webUsed === 'boolean') {
            currentMessages = currentMessages.map((m) =>
              m.id === assistantMsgId ? { ...m, webGrounded: payload.webUsed } : m
            );
            onUpdateThread({
              ...activeThread,
              title: nextTitle,
              persona: chosenPersona,
              language: chosenLanguage,
              messages: currentMessages,
              updatedAt: Date.now(),
            });
          }

          if (payload.delta) {
            accumulatedText += payload.delta;
            currentMessages = currentMessages.map((m) =>
              m.id === assistantMsgId ? { ...m, text: accumulatedText } : m
            );
            onUpdateThread({
              ...activeThread,
              title: nextTitle,
              persona: chosenPersona,
              language: chosenLanguage,
              messages: currentMessages,
              updatedAt: Date.now(),
            });
          }

          if (
            (Array.isArray(payload.sources) && payload.sources.length > 0) ||
            (Array.isArray(payload.searchQueries) && payload.searchQueries.length > 0)
          ) {
            currentMessages = currentMessages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    sources: payload.sources ?? m.sources,
                    searchQueries: payload.searchQueries ?? m.searchQueries,
                  }
                : m
            );
            onUpdateThread({
              ...activeThread,
              title: nextTitle,
              persona: chosenPersona,
              language: chosenLanguage,
              messages: currentMessages,
              updatedAt: Date.now(),
            });
          }
        }
      }

      if ((options?.autoSpeak || autoSpeakReplies) && accumulatedText.trim()) {
        void handleSpeakMessage(assistantMsgId, accumulatedText);
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort) {
        currentMessages = currentMessages.map((m) =>
          m.id === assistantMsgId && !m.text.trim()
            ? { ...m, text: '_Génération interrompue par l’utilisateur._' }
            : m
        );
      } else {
        const msg = err instanceof Error ? err.message : 'Erreur lors de la génération.';
        setErrorMessage(msg);
        currentMessages = currentMessages.filter(
          (m) => m.id !== assistantMsgId || m.text.length > 0
        );
      }
      onUpdateThread({
        ...activeThread,
        title: nextTitle,
        persona: chosenPersona,
        language: chosenLanguage,
        messages: currentMessages,
        updatedAt: Date.now(),
      });
    } finally {
      abortControllerRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      {/* Thread history sub-rail on desktop */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0E131D] xl:flex">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Conversations avant
          </span>
          <button
            type="button"
            onClick={() => onNewThread(currentPersona)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Nouveau
          </button>
        </div>

        <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#111827]">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              type="text"
              value={threadSearch}
              onChange={(e) => setThreadSearch(e.target.value)}
              placeholder="Rechercher…"
              className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none dark:text-slate-200"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {threads
            .filter((t) =>
              !threadSearch.trim()
                ? true
                : t.title.toLowerCase().includes(threadSearch.trim().toLowerCase())
            )
            .map((t) => {
            const isActive = t.id === activeThread?.id;
            const isRenaming = renamingThreadId === t.id;
            return (
              <div
                key={t.id}
                className={`group flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? 'bg-slate-100 text-slate-900 font-medium dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/50'
                }`}
              >
                {isRenaming ? (
                  <div className="flex w-full items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitRename();
                        } else if (e.key === 'Escape') {
                          setRenamingThreadId(null);
                        }
                      }}
                      className="min-w-0 flex-1 rounded border border-blue-500 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none dark:bg-[#0B101B] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={commitRename}
                      aria-label="Enregistrer le nom"
                      className="rounded p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingThreadId(null)}
                      aria-label="Annuler"
                      className="rounded p-1 text-slate-400 hover:text-slate-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelectThread(t.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-[13px]">{t.title}</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                        {PERSONAS.find((p) => p.id === t.persona)?.name} ·{' '}
                        {LANGUAGES.find((l) => l.id === t.language)?.label ?? 'Auto'}
                      </div>
                    </button>
                    <div className="ml-1 flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        aria-label="Renommer la conversation"
                        onClick={() => startRenaming(t.id, t.title)}
                        className="rounded p-1 text-slate-400 opacity-0 transition-opacity hover:text-blue-600 group-hover:opacity-100 focus:opacity-100"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      {threads.length > 1 && (
                        <button
                          type="button"
                          aria-label="Supprimer la conversation"
                          onClick={() => onDeleteThread(t.id)}
                          className="rounded p-1 text-slate-400 opacity-0 transition-opacity hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main chat canvas */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#F8FAFC] dark:bg-[#0B0F17]">
        {/* Persona & Language toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-[#0E131D]">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
              {PERSONAS.map((p) => {
                const active = currentPersona === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePersonaSwitch(p.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
              <Globe className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <select
                aria-label="Langue de discussion"
                value={currentLanguage}
                onChange={(e) => handleLanguageSwitch(e.target.value as ChatLanguage)}
                className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none dark:text-slate-200"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id} className="dark:bg-slate-900">
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
              <Search className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <select
                aria-label="Mode de recherche Google"
                title="Auto : l'IA répond seule aux discussions simples et cherche sur Google si nécessaire"
                value={webSearchMode}
                onChange={(e) => setWebSearchMode(e.target.value as WebSearchMode)}
                className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none dark:text-slate-200"
              >
                <option value="auto" className="dark:bg-slate-900">
                  Google Auto (Smart)
                </option>
                <option value="always" className="dark:bg-slate-900">
                  Toujours Google
                </option>
                <option value="off" className="dark:bg-slate-900">
                  IA seule (Direct)
                </option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              title={`${activeTier.name} : ${activeTier.description} (${activeTier.contextLimit} messages de mémoire)`}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${activeTier.badgeClass}`}
            >
              <Zap className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              <span className="hidden sm:inline">{activeTier.modelLabel}</span>
              <span className="sm:hidden">{activeTier.name.split(' ')[0]}</span>
              <div className="flex items-center gap-0.5 ml-0.5" title={`Puissance IA ${activeTier.powerLevel}/5`}>
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <span
                    key={lvl}
                    className={`inline-block h-1.5 w-1.5 rounded-full ${
                      lvl <= activeTier.powerLevel
                        ? 'bg-amber-500 dark:bg-amber-400'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  />
                ))}
              </div>
            </div>

            <span
              className={`hidden md:inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                isUnlimitedChat
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : isFreeCooldownReached
                  ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {isUnlimitedChat
                ? 'Discussions illimitées (Premium)'
                : isFreeCooldownReached
                ? `Cycle 12h · Reset dans ${resetCountdownLabel}`
                : freeWindowStartedAtMs > 0 && !windowExpired
                ? `Gratuit · Cycle 12h (reset ${resetCountdownLabel})`
                : 'Gratuit · Cycle 12h (réinitialisation auto)'}
            </span>

            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Paramètres</span>
            </button>

            {currentPlanId === 'free' ? (
              <button
                type="button"
                onClick={() => onNavigate?.('billing', 'upgrade')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:brightness-110 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Booster l'IA (2 €)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate?.('billing', 'upgrade')}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Forfaits</span>
              </button>
            )}

            <div className="relative xl:hidden">
              <button
                type="button"
                onClick={() => setShowMobileHistory((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <History className="h-3.5 w-3.5" />
                <span>Historique ({threads.length})</span>
              </button>

              {showMobileHistory && (
                <div className="absolute right-0 top-10 z-40 w-72 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-[#111827]">
                  <div className="flex items-center justify-between border-b border-slate-100 px-2 pb-2 dark:border-slate-800">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Conversations précédentes
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMobileHistory(false)}
                      className="rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1.5 max-h-64 space-y-1 overflow-y-auto">
                    {threads.map((t) => {
                      const active = t.id === activeThread?.id;
                      const isRenaming = renamingThreadId === t.id;
                      return (
                        <div
                          key={t.id}
                          className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-xs ${
                            active
                              ? 'bg-slate-100 font-semibold text-slate-900 dark:bg-slate-800 dark:text-white'
                              : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          {isRenaming ? (
                            <div className="flex w-full items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitRename();
                                  } else if (e.key === 'Escape') {
                                    setRenamingThreadId(null);
                                  }
                                }}
                                className="min-w-0 flex-1 rounded border border-blue-500 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none dark:bg-[#0B101B] dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={commitRename}
                                className="rounded p-1 text-emerald-600"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectThread(t.id);
                                  setShowMobileHistory(false);
                                }}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="truncate">{t.title}</div>
                                <div className="text-[10px] text-slate-400">
                                  {new Date(t.updatedAt).toLocaleDateString('fr-FR', {
                                    day: 'numeric',
                                    month: 'short',
                                  })}{' '}
                                  · {t.messages.length} msg
                                </div>
                              </button>
                              <div className="ml-1 flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  aria-label="Renommer"
                                  onClick={() => startRenaming(t.id, t.title)}
                                  className="rounded p-1 text-slate-400 hover:text-blue-600"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                {threads.length > 1 && (
                                  <button
                                    type="button"
                                    aria-label="Supprimer"
                                    onClick={() => onDeleteThread(t.id)}
                                    className="rounded p-1 text-slate-400 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNewThread(currentPersona)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 xl:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              Nouveau chat
            </button>
          </div>
        </div>

        {/* Tier status banner when on free plan */}
        {currentPlanId === 'free' && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-200/70 bg-gradient-to-r from-amber-50/90 via-blue-50/80 to-indigo-50/80 px-4 py-2 text-xs text-slate-800 dark:border-amber-900/40 dark:from-amber-950/30 dark:via-blue-950/20 dark:to-indigo-950/20 dark:text-slate-200">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-400">
                <Zap className="h-3 w-3" />
              </span>
              <span className="truncate">
                <strong>IA Gratuite active ({activeTier.modelLabel} · Puissance 1/5)</strong> — Montez en forfait (dès 2 € / 10 000 Ar) pour débloquer l’IA Gemini 4, le raisonnement approfondi et le chat illimité.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate?.('billing', 'upgrade')}
              className="shrink-0 font-semibold text-blue-600 hover:text-blue-700 underline underline-offset-2 dark:text-blue-400"
            >
              Augmenter mon IA →
            </button>
          </div>
        )}

        {/* Messages scroll region */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto max-w-3xl space-y-6">
            {activeThread && activeThread.messages.length === 0 ? (
              <div className="py-6 sm:py-12">
                <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl text-balance dark:text-white">
                  Discutez à l’écrit ou à la voix dans toutes les langues
                </h1>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Parlez en malagasy, français, anglais, arabe ou chinois, enrichissez vos réponses
                  en temps réel avec Recherche Google et passez de ChatGPT, Claude à Grok en un clic.
                </p>

                {/* Quick-action shortcuts */}
                <div className="mt-6 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigate?.('billing')}
                    className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 whitespace-nowrap shrink-0 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Passer à Premium (dès 2 €)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setWebSearchMode('always');
                      setInput('Quelles sont les dernières actualités économiques et technologiques aujourd’hui à Madagascar et dans le monde ?');
                      textareaRef.current?.focus();
                    }}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Search className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Recherche Google en direct</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate?.('video', undefined, { prompt: input.trim() || undefined })}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Video className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Créer une vidéo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onNavigate?.('apps', undefined, {
                        prompt: input.trim() || undefined,
                        projectType: 'website',
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Globe className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Créer un site web</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onNavigate?.('apps', undefined, {
                        prompt: input.trim() || undefined,
                        projectType: 'app',
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Code2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Créer une application</span>
                  </button>
                </div>

                <div className="mt-6 grid gap-4 sm:grid-cols-3">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => sendMessage(item.prompt, item.persona, item.language)}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-blue-500/60 hover:bg-slate-50/70 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-blue-500/50 dark:hover:bg-slate-800/60"
                    >
                      <div>
                        <div className="text-xs font-medium text-blue-600 dark:text-blue-400">
                          {PERSONAS.find((p) => p.id === item.persona)?.name} ·{' '}
                          {LANGUAGES.find((l) => l.id === item.language)?.label}
                        </div>
                        <div className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                          {item.title}
                        </div>
                      </div>
                      <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {item.prompt}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeThread?.messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isSpeaking = speakingMessageId === msg.id;
                const isLoadingTts = loadingTtsId === msg.id;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {isUser
                          ? 'Vous'
                          : PERSONAS.find((p) => p.id === (msg.persona ?? currentPersona))?.name}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(msg.createdAt).toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {!isUser && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              msg.webGrounded
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {msg.webGrounded ? 'Recherche Google' : 'Réponse directe IA'}
                          </span>
                          {msg.aiTier && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                title={`${msg.aiTier.name} (Raisonnement : ${msg.aiTier.thinkingLevel})`}
                                className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                <Zap className="h-2.5 w-2.5 text-amber-500 shrink-0" />
                                <span>{msg.aiTier.modelLabel || msg.aiTier.name}</span>
                                <span className="text-amber-600 dark:text-amber-400">
                                  ({msg.aiTier.powerLevel}/5)
                                </span>
                              </span>
                            </>
                          )}
                        </>
                      )}
                    </div>

                    {isUser ? (
                      <div className="max-w-[85%] rounded-2xl bg-slate-900 px-4 py-3 text-sm leading-relaxed text-white dark:bg-blue-600">
                        {msg.attachmentName && (
                          <div className="mb-1.5 text-xs text-slate-300 dark:text-blue-100">
                            Image jointe : {msg.attachmentName}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                      </div>
                    ) : (
                      <div className="w-full rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-200">
                        {msg.text ? (
                          <div className="prose prose-sm max-w-none prose-slate dark:prose-invert prose-pre:bg-slate-900 prose-pre:text-slate-100 prose-code:font-mono">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.text}</ReactMarkdown>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                            <span>
                              {msg.webGrounded
                                ? 'Recherche Google en temps réel et rédaction…'
                                : 'Rédaction de la réponse en cours…'}
                            </span>
                          </div>
                        )}

                        {((msg.searchQueries && msg.searchQueries.length > 0) ||
                          (msg.sources && msg.sources.length > 0)) && (
                          <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                            {msg.searchQueries && msg.searchQueries.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <Search className="h-3 w-3 shrink-0 text-blue-600 dark:text-blue-400" />
                                <span className="font-semibold">Requêtes Google :</span>
                                <span>{msg.searchQueries.join(' · ')}</span>
                              </div>
                            )}

                            {msg.sources && msg.sources.length > 0 && (
                              <div>
                                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                  Sources Google en temps réel
                                </div>
                                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
                                  {msg.sources.map((src) => (
                                    <a
                                      key={src.uri}
                                      href={src.uri}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                                    >
                                      <span className="max-w-[240px] truncate">{src.title}</span>
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                    </a>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {msg.text && !isStreaming && (
                          <div className="mt-3 flex items-center justify-end gap-4 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                            <button
                              type="button"
                              onClick={() => handleSpeakMessage(msg.id, msg.text)}
                              disabled={isLoadingTts}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:text-white"
                            >
                              {isLoadingTts ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                                  <span>Synthèse…</span>
                                </>
                              ) : isSpeaking ? (
                                <>
                                  <Square className="h-3 w-3 text-rose-600" />
                                  <span>Arrêter</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="h-3.5 w-3.5" />
                                  <span>Écouter</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopy(msg.id, msg.text)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                            >
                              {copiedId === msg.id ? (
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
                    )}
                  </div>
                );
              })
            )}
            <div ref={scrollEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-slate-200 bg-white px-4 py-3 sm:px-8 dark:border-slate-800 dark:bg-[#0E131D]">
          <div className="mx-auto max-w-3xl">
            {isFreeCooldownReached && (
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                <span>
                  Limite du cycle gratuit de 12 h atteinte. Votre accès se réinitialisera
                  automatiquement dans <strong>{resetCountdownLabel}</strong>, ou passez à Premium
                  (dès 2 € / 10 000 Ar) pour discuter en illimité.
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate?.('billing', 'upgrade')}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                >
                  Passer à Premium (2 €)
                </button>
              </div>
            )}

            {errorMessage && (
              <div className="mb-2.5 flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                <span>{errorMessage}</span>
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  className="ml-2 rounded p-0.5 hover:bg-rose-100 dark:hover:bg-rose-900/50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {attachment && (
              <div className="mb-2 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <span className="truncate">Image prête : {attachment.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  className="ml-2 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {pendingMicMode && (
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-slate-100">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">
                    Autoriser l’accès au microphone de votre téléphone ?
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                    Kintana AI n’accède au micro qu’avec votre accord pour la dictée et la voix.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPendingMicMode(null)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Refuser
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const modeToStart = pendingMicMode;
                      setPendingMicMode(null);
                      onUpdateDevicePermissions({
                        ...devicePermissions,
                        microphoneAccepted: true,
                        consentUpdatedAt: Date.now(),
                      });
                      void toggleVoiceRecording(modeToStart, true);
                    }}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    J’accepte
                  </button>
                </div>
              </div>
            )}

            {(isRecording || isTranscribing) && (
              <div className="mb-2 flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
                <span>
                  {isRecording
                    ? recordingMode === 'talk'
                      ? 'Mode Parler actif — arrêtez pour envoyer et écouter la réponse vocale'
                      : 'Dictée vocale en cours — cliquez sur Stop pour transcrire'
                    : 'Transcription audio multilingue en cours…'}
                </span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-2.5 focus-within:border-blue-500 dark:border-slate-700 dark:bg-[#111827]"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder={personaMeta.placeholder}
                className="max-h-40 min-h-[42px] w-full resize-none bg-transparent px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
              />

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="relative flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowPlusMenu((v) => !v);
                      setShowModeMenu(false);
                    }}
                    title="Ajouter une image ou activer Recherche Google"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Plus className="h-4 w-4" />
                  </button>

                  {showPlusMenu && (
                    <div className="absolute bottom-11 left-0 z-30 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-[#0E131D]">
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          fileInputRef.current?.click();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <ImagePlus className="h-4 w-4 text-slate-500" />
                        <span>Joindre une image</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setWebSearchMode((m) => (m === 'always' ? 'auto' : 'always'));
                          setShowPlusMenu(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span className="flex items-center gap-2.5">
                          <Search className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                          <span>Forcer Recherche Google</span>
                        </span>
                        {webSearchMode === 'always' && <Check className="h-3.5 w-3.5 text-blue-600" />}
                      </button>
                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          onNavigate?.('video', undefined, { prompt: input.trim() || undefined });
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Video className="h-4 w-4 text-slate-500" />
                        <span>Fabriquer une vidéo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          onNavigate?.('apps', undefined, {
                            prompt: input.trim() || undefined,
                            projectType: 'website',
                          });
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Globe className="h-4 w-4 text-slate-500" />
                        <span>Fabriquer un site web</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          onNavigate?.('apps', undefined, {
                            prompt: input.trim() || undefined,
                            projectType: 'app',
                          });
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Code2 className="h-4 w-4 text-slate-500" />
                        <span>Fabriquer une application</span>
                      </button>
                    </div>
                  )}

                  {/* Quick Model + Speed selector like "Rapide v" */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setShowModeMenu((v) => !v);
                        setShowPlusMenu(false);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      <Zap className="h-3.5 w-3.5 text-amber-500" />
                      <span>
                        {speedLabel} · {currentPersona === 'chatgpt' ? 'ChatGPT' : currentPersona === 'claude' ? 'Claude' : 'Grok'}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    </button>

                    {showModeMenu && (
                      <div className="absolute bottom-11 left-0 z-30 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-[#0E131D]">
                        <div className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                          Modèle IA
                        </div>
                        <div className="mt-1.5 space-y-1">
                          {PERSONAS.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                handlePersonaSwitch(p.id);
                                setShowModeMenu(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                                currentPersona === p.id
                                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                              }`}
                            >
                              <span>{p.name}</span>
                              {currentPersona === p.id && <Check className="h-3.5 w-3.5" />}
                            </button>
                          ))}
                        </div>

                        <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] font-semibold text-slate-400 dark:border-slate-800 dark:text-slate-500">
                          Vitesse de réponse
                        </div>
                        <div className="mt-1.5 grid grid-cols-3 gap-1">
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
                              onClick={() => {
                                onChangeSpeed(sp.id);
                                setShowModeMenu(false);
                              }}
                              className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                                responseSpeed === sp.id
                                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {sp.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {webSearchMode !== 'off' && (
                    <button
                      type="button"
                      onClick={() =>
                        setWebSearchMode((m) =>
                          m === 'auto' ? 'always' : m === 'always' ? 'off' : 'auto'
                        )
                      }
                      title="Basculer entre Google Auto, Toujours Google et IA seule"
                      className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>
                        {webSearchMode === 'auto' ? 'Google Auto' : 'Toujours Google'}
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleVoiceRecording('dictate')}
                    disabled={isTranscribing || isStreaming || (isRecording && recordingMode !== 'dictate')}
                    title={isRecording && recordingMode === 'dictate' ? 'Arrêter la dictée' : 'Dicter au micro'}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                      isRecording && recordingMode === 'dictate'
                        ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    } disabled:opacity-50`}
                  >
                    {isTranscribing && recordingMode === 'dictate' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isRecording && recordingMode === 'dictate' ? (
                      <Square className="h-3.5 w-3.5" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>

                  {isStreaming ? (
                    <button
                      type="button"
                      onClick={handleStopGeneration}
                      className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 whitespace-nowrap"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>Arrêter</span>
                    </button>
                  ) : input.trim() ? (
                    <button
                      type="submit"
                      className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                    >
                      <span>Envoyer</span>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleVoiceRecording('talk')}
                      disabled={isTranscribing || (isRecording && recordingMode !== 'talk')}
                      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        isRecording && recordingMode === 'talk'
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700'
                      } disabled:opacity-50`}
                    >
                      {isTranscribing && recordingMode === 'talk' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isRecording && recordingMode === 'talk' ? (
                        <>
                          <Square className="h-3 w-3" />
                          <span>Arrêter</span>
                        </>
                      ) : (
                        <>
                          <AudioLines className="h-3.5 w-3.5" />
                          <span>Parler</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
