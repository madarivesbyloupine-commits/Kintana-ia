import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import {
  Download,
  Film,
  FolderOpen,
  ImagePlus,
  Info,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Square,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import type {
  CameraMotion,
  ChatPersona,
  ResponseSpeed,
  SceneVisualType,
  VideoAspectRatio,
  VideoProject,
  VideoScene,
  VideoSceneTransition,
  VideoStyle,
} from '../types/studio';

interface VideoStudioProps {
  credits?: number;
  userUid?: string;
  currentPlanId?: string;
  onConsumeCredit: () => boolean;
  defaultPersona?: ChatPersona;
  defaultSpeed?: ResponseSpeed;
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
}

const VIDEO_STYLES: Array<{ id: VideoStyle; label: string }> = [
  { id: 'cinematique', label: 'Cinématique' },
  { id: 'anime', label: 'Animation 2D' },
  { id: 'minimaliste', label: 'Minimaliste' },
  { id: 'documentaire', label: 'Documentaire' },
];

const QUICK_BRIEFS = [
  'Présentation dynamique d’une fintech malgache connectant MVola et le commerce international.',
  'Voyage visuel au coucher du soleil sur l’Allée des Baobabs à Morondava avec narration inspirante.',
  'Lancement d’une application mobile de productivité pour équipes créatives en Afrique francophone.',
];

const VIDEO_STORAGE_KEY = 'kintana_video_projects_v1';

async function compressImageToDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Lecture de l’image impossible.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format d’image non reconnu.'));
    el.src = rawDataUrl;
  });
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));
  const offscreen = document.createElement('canvas');
  offscreen.width = targetW;
  offscreen.height = targetH;
  const octx = offscreen.getContext('2d');
  if (!octx) return rawDataUrl;
  octx.drawImage(img, 0, 0, targetW, targetH);
  return offscreen.toDataURL('image/jpeg', 0.78);
}

function drawSceneFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: VideoScene,
  sceneProgress: number,
  globalTimeSec: number,
  imageCache: Map<string, HTMLImageElement>
) {
  // Smooth gradient background
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, scene.primaryColor);
  grad.addColorStop(1, scene.secondaryColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const transitionType = scene.transition ?? 'fade';
  const entryT = Math.min(1, sceneProgress * 5);

  ctx.save();
  // Entry transition transform
  if (transitionType === 'slide') {
    ctx.translate((1 - entryT) * width * 0.14, 0);
    ctx.globalAlpha = 0.25 + entryT * 0.75;
  } else if (transitionType === 'zoom') {
    const zScale = 0.92 + entryT * 0.08;
    ctx.translate(width / 2, height / 2);
    ctx.scale(zScale, zScale);
    ctx.translate(-width / 2, -height / 2);
    ctx.globalAlpha = 0.25 + entryT * 0.75;
  } else if (transitionType === 'fade') {
    ctx.globalAlpha = 0.15 + entryT * 0.85;
  }

  // Camera transform
  const cx = width / 2;
  const cy = height / 2;
  ctx.translate(cx, cy);
  if (scene.cameraMotion === 'zoom-in') {
    const scale = 1 + sceneProgress * 0.08;
    ctx.scale(scale, scale);
  } else if (scene.cameraMotion === 'pan-left') {
    ctx.translate(-sceneProgress * 28, 0);
  } else if (scene.cameraMotion === 'pan-right') {
    ctx.translate(sceneProgress * 28, 0);
  } else if (scene.cameraMotion === 'orbit') {
    ctx.rotate(Math.sin(sceneProgress * Math.PI) * 0.025);
  }
  ctx.translate(-cx, -cy);

  // User uploaded background image if present
  if (scene.imageDataUrl) {
    const cachedImg = imageCache.get(scene.imageDataUrl);
    if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
      const imgRatio = cachedImg.naturalWidth / cachedImg.naturalHeight;
      const canvasRatio = width / height;
      let drawW = width;
      let drawH = height;
      if (imgRatio > canvasRatio) {
        drawH = height;
        drawW = height * imgRatio;
      } else {
        drawW = width;
        drawH = width / imgRatio;
      }
      ctx.save();
      ctx.globalAlpha *= 0.82;
      ctx.drawImage(cachedImg, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
      ctx.restore();
    }
  }

  const speed = scene.tempo === 'dynamique' ? 2.2 : scene.tempo === 'lent' ? 0.8 : 1.4;
  const t = globalTimeSec * speed;

  // Procedural visual composition
  if (scene.visualType === 'particles') {
    for (let i = 0; i < 42; i++) {
      const px = ((Math.sin(i * 12.9898 + t * 0.35) + 1) * 0.5) * width;
      const py = ((Math.cos(i * 78.233 + t * 0.25) + 1) * 0.5) * height;
      const radius = 2 + (i % 5) * 2.2;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fillStyle = i % 3 === 0 ? scene.accentColor : 'rgba(255,255,255,0.22)';
      ctx.globalAlpha = 0.25 + (Math.sin(t + i) + 1) * 0.25;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (scene.visualType === 'waves') {
    for (let w = 0; w < 4; w++) {
      ctx.beginPath();
      const baseY = height * (0.45 + w * 0.11);
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 16) {
        const y =
          baseY +
          Math.sin(x * 0.008 + t + w * 1.1) * (24 + w * 8) +
          Math.cos(x * 0.004 - t * 0.6) * 14;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = w === 0 ? scene.accentColor : 'rgba(255,255,255,0.12)';
      ctx.globalAlpha = w === 0 ? 0.35 : 0.2;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (scene.visualType === 'geometric') {
    const count = 8;
    for (let i = 0; i < count; i++) {
      const size = (Math.min(width, height) * 0.14) * (1 + i * 0.22);
      const rot = t * 0.25 * (i % 2 === 0 ? 1 : -1) + i * 0.3;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.strokeStyle = i % 2 === 0 ? scene.accentColor : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.35;
      ctx.strokeRect(-size / 2, -size / 2, size, size);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  } else if (scene.visualType === 'horizon') {
    const sunY = height * (0.58 - sceneProgress * 0.12);
    const sunRadius = Math.min(width, height) * 0.16;
    const sunGrad = ctx.createRadialGradient(cx, sunY, 4, cx, sunY, sunRadius * 1.8);
    sunGrad.addColorStop(0, scene.accentColor);
    sunGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(cx, sunY, sunRadius * 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Horizon ridge
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.moveTo(0, height * 0.68);
    for (let x = 0; x <= width; x += 24) {
      const hill = Math.sin(x * 0.007 + 1.4) * 26 + Math.cos(x * 0.015) * 12;
      ctx.lineTo(x, height * 0.68 + hill);
    }
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();
  } else {
    // Typography minimal grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    const step = 64;
    for (let x = 0; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Contrast scrim for text legibility
  const scrim = ctx.createLinearGradient(0, height * 0.25, 0, height);
  scrim.addColorStop(0, 'rgba(0,0,0,0.12)');
  scrim.addColorStop(1, 'rgba(0,0,0,0.72)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, width, height);

  // Kinetic headline with fade-in + subtle upward slide
  const fadeAlpha = Math.min(1, sceneProgress * 4) * (sceneProgress > 0.88 ? (1 - sceneProgress) / 0.12 : 1);
  const slideY = (1 - Math.min(1, sceneProgress * 3)) * 18;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, fadeAlpha));

  // Accent bar
  const barWidth = 48;
  ctx.fillStyle = scene.accentColor;
  ctx.fillRect(cx - barWidth / 2, cy - 64 + slideY, barWidth, 4);

  // Headline
  const headlineSize = width > height ? 44 : 34;
  ctx.font = `700 ${headlineSize}px "Bricolage Grotesque", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  wrapCanvasText(ctx, scene.kineticHeadline, cx, cy - 12 + slideY, width * 0.78, headlineSize * 1.18);

  // Narration subtitle bar
  const subSize = width > height ? 19 : 16;
  ctx.font = `500 ${subSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
  wrapCanvasText(ctx, scene.subtitle, cx, height - 64, width * 0.82, subSize * 1.35);

  ctx.restore();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
) {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';

  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = testLine;
    }
  }
  if (line) lines.push(line);

  const offset = ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((l, i) => {
    ctx.fillText(l, x, y - offset + i * lineHeight);
  });
}

export const VideoStudio: React.FC<VideoStudioProps> = ({
  credits = 1,
  userUid,
  currentPlanId,
  onConsumeCredit,
  defaultPersona = 'chatgpt',
  defaultSpeed = 'fast',
  initialPrompt,
  onClearInitialPrompt,
}) => {
  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [persona, setPersona] = useState<ChatPersona>(defaultPersona);
  const [speed, setSpeed] = useState<ResponseSpeed>(defaultSpeed);
  const [style, setStyle] = useState<VideoStyle>('cinematique');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [durationSeconds, setDurationSeconds] = useState<number>(12);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isLoadingVoice, setIsLoadingVoice] = useState(false);
  const [isSpeakingVoice, setIsSpeakingVoice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [savedVideos, setSavedVideos] = useState<VideoProject[]>(() => {
    try {
      const raw = localStorage.getItem(VIDEO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as VideoProject[];
        if (Array.isArray(parsed)) return parsed.slice(0, 10);
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });
  const [project, setProject] = useState<VideoProject | null>(null);
  const [selectedSceneIndex, setSelectedSceneIndex] = useState<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [posterFailed, setPosterFailed] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const sceneImageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setPrompt(initialPrompt);
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    try {
      localStorage.setItem(VIDEO_STORAGE_KEY, JSON.stringify(savedVideos.slice(0, 10)));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedVideos]);

  // Preload custom scene images into cache whenever project changes
  useEffect(() => {
    if (!project) return;
    for (const sc of project.scenes) {
      if (sc.imageDataUrl && !imageCacheRef.current.has(sc.imageDataUrl)) {
        const img = new Image();
        img.src = sc.imageDataUrl;
        imageCacheRef.current.set(sc.imageDataUrl, img);
      }
    }
  }, [project]);

  useEffect(() => {
    if (!userUid) return;
    let active = true;
    const loadRemoteVideos = async () => {
      try {
        const q = query(
          collection(db, 'users', userUid, 'videoProjects'),
          where('ownerUid', '==', userUid)
        );
        const snap = await getDocs(q);
        if (!active || snap.empty) return;
        const remote = snap.docs
          .map((d) => {
            const raw = d.data() as Partial<VideoProject> & { createdAtMs?: number };
            if (!raw.title || !Array.isArray(raw.scenes)) return null;
            return {
              id: raw.id || d.id,
              title: raw.title,
              prompt: raw.prompt || '',
              style: raw.style || 'cinematique',
              aspectRatio: raw.aspectRatio === '9:16' ? '9:16' : '16:9',
              totalDurationSec: Number(raw.totalDurationSec) || 12,
              scenes: raw.scenes,
              createdAt: typeof raw.createdAtMs === 'number' ? raw.createdAtMs : Date.now(),
            } as VideoProject;
          })
          .filter((item): item is VideoProject => item !== null)
          .sort((a, b) => b.createdAt - a.createdAt);

        if (remote.length > 0) {
          setSavedVideos((prev) => {
            const remoteIds = new Set(remote.map((r) => r.id));
            const localOnly = prev.filter((v) => !remoteIds.has(v.id));
            return [...remote, ...localOnly]
              .sort((a, b) => b.createdAt - a.createdAt)
              .slice(0, 10);
          });
        }
      } catch {
        // Optional offline fallback
      }
    };
    void loadRemoteVideos();
    return () => {
      active = false;
    };
  }, [userUid]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const persistVideoProject = async (vid: VideoProject) => {
    setSavedVideos((prev) => [vid, ...prev.filter((v) => v.id !== vid.id)].slice(0, 10));
    if (!userUid) return;
    const safeId = vid.id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return;
    try {
      const sanitizedScenes = vid.scenes.slice(0, 6).map((sc) => ({
        ...sc,
        imageDataUrl:
          sc.imageDataUrl && sc.imageDataUrl.length <= 120000 ? sc.imageDataUrl : undefined,
      }));
      await setDoc(doc(db, 'users', userUid, 'videoProjects', safeId), {
        id: safeId,
        ownerUid: userUid,
        title: vid.title.slice(0, 120),
        prompt: (vid.prompt || '').slice(0, 2000),
        style: vid.style,
        aspectRatio: vid.aspectRatio,
        totalDurationSec: vid.totalDurationSec,
        scenes: sanitizedScenes,
        createdAtMs: Math.round(vid.createdAt),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Unverified email or offline falls back cleanly to localStorage
    }
  };

  const handleDeleteSavedVideo = (id: string) => {
    setSavedVideos((prev) => prev.filter((v) => v.id !== id));
    if (project?.id === id) {
      setProject(null);
      setIsPlaying(false);
    }
    if (userUid) {
      const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
      if (safeId) {
        void deleteDoc(doc(db, 'users', userUid, 'videoProjects', safeId)).catch(() => {});
      }
    }
  };

  const getSceneAtTime = useCallback(
    (timeSec: number): { scene: VideoScene; localProgress: number; index: number } | null => {
      if (!project || project.scenes.length === 0) return null;
      let acc = 0;
      for (let i = 0; i < project.scenes.length; i++) {
        const s = project.scenes[i];
        if (timeSec <= acc + s.durationSec || i === project.scenes.length - 1) {
          const localProgress = Math.max(0, Math.min(1, (timeSec - acc) / s.durationSec));
          return { scene: s, localProgress, index: i };
        }
        acc += s.durationSec;
      }
      return null;
    },
    [project]
  );

  // Render current canvas frame
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !project) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const info = getSceneAtTime(elapsedSec);
    if (!info) return;

    drawSceneFrame(
      ctx,
      canvas.width,
      canvas.height,
      info.scene,
      info.localProgress,
      elapsedSec,
      imageCacheRef.current
    );
  }, [project, elapsedSec, getSceneAtTime]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying || !project) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    lastFrameTimeRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameTimeRef.current) / 1000);
      lastFrameTimeRef.current = now;

      setElapsedSec((prev) => {
        const next = prev + dt;
        if (next >= project.totalDurationSec) {
          setIsPlaying(false);
          return project.totalDurationSec;
        }
        return next;
      });

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, project]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;

    if (credits <= 0) {
      setErrorMsg('Crédits épuisés. Passez à un forfait supérieur pour créer de nouvelles vidéos.');
      return;
    }

    setErrorMsg(null);
    setIsGenerating(true);
    setIsPlaying(false);

    try {
      const res = await fetch('/api/video/storyboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          style,
          aspectRatio,
          durationSeconds,
          persona,
          speed,
          planId: currentPlanId,
        }),
      });

      const data = (await res.json()) as VideoProject & { error?: string };
      if (!res.ok || !Array.isArray(data.scenes) || data.scenes.length === 0) {
        throw new Error(data.error || 'Erreur lors de la création de la vidéo.');
      }

      const normalized: VideoProject = {
        ...data,
        scenes: data.scenes.map((sc) => ({
          ...sc,
          transition: sc.transition ?? 'fade',
        })),
      };

      // Deduct credit ONLY AFTER successful generation
      onConsumeCredit();
      setProject(normalized);
      setSelectedSceneIndex(0);
      void persistVideoProject(normalized);
      setElapsedSec(0);
      setIsPlaying(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur réseau inattendue.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleUpdateScene = (index: number, patch: Partial<VideoScene>) => {
    if (!project) return;
    const nextScenes = project.scenes.map((sc, idx) =>
      idx === index ? { ...sc, ...patch } : sc
    );
    const totalDurationSec = Number(
      nextScenes.reduce((acc, sc) => acc + Math.max(1, Number(sc.durationSec) || 2), 0).toFixed(1)
    );
    const updated: VideoProject = {
      ...project,
      scenes: nextScenes,
      totalDurationSec,
    };
    setProject(updated);
    void persistVideoProject(updated);
  };

  const handleSceneImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !project) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Sélectionnez une image PNG, JPEG ou WebP.');
      return;
    }
    try {
      const compressedUrl = await compressImageToDataUrl(file);
      const img = new Image();
      img.onload = () => {
        imageCacheRef.current.set(compressedUrl, img);
        handleUpdateScene(selectedSceneIndex, { imageDataUrl: compressedUrl });
      };
      img.src = compressedUrl;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de charger cette image.');
    }
  };

  const handleToggleVoiceover = async () => {
    if (!project) return;
    if (isSpeakingVoice && audioRef.current) {
      audioRef.current.pause();
      setIsSpeakingVoice(false);
      return;
    }
    setIsLoadingVoice(true);
    setErrorMsg(null);
    try {
      const narrationScript = project.scenes.map((s) => s.subtitle).join('. ');
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: narrationScript, voiceName: 'Kore' }),
      });
      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Voix off indisponible.');
      }
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setIsSpeakingVoice(false);
      audio.onerror = () => setIsSpeakingVoice(false);
      setIsSpeakingVoice(true);
      if (!isPlaying) {
        setElapsedSec(0);
        setIsPlaying(true);
      }
      await audio.play();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur voix off.');
      setIsSpeakingVoice(false);
    } finally {
      setIsLoadingVoice(false);
    }
  };

  const handleExportWebM = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !project || isExporting) return;
    if (typeof MediaRecorder === 'undefined') {
      setErrorMsg("L'export vidéo WebM n'est pas pris en charge par ce navigateur.");
      return;
    }

    setIsExporting(true);
    setIsPlaying(false);
    setErrorMsg(null);

    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      recorder.start();

      const ctx = canvas.getContext('2d');
      const fps = 30;
      const totalFrames = Math.ceil(project.totalDurationSec * fps);

      for (let f = 0; f <= totalFrames; f++) {
        const t = f / fps;
        const info = getSceneAtTime(t);
        if (ctx && info) {
          drawSceneFrame(
            ctx,
            canvas.width,
            canvas.height,
            info.scene,
            info.localProgress,
            t,
            imageCacheRef.current
          );
        }
        setElapsedSec(t);
        await new Promise((r) => setTimeout(r, 1000 / fps));
      }

      recorder.stop();
      await stopped;

      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${project.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'kintana-video'}.webm`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Échec de l’export vidéo.');
    } finally {
      setIsExporting(false);
    }
  };

  const canvasWidth = (project?.aspectRatio ?? aspectRatio) === '9:16' ? 540 : 960;
  const canvasHeight = (project?.aspectRatio ?? aspectRatio) === '9:16' ? 960 : 540;
  const activeSceneInfo = getSceneAtTime(elapsedSec);

  const selectedScene = project?.scenes[selectedSceneIndex] ?? project?.scenes[0];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-[#F8FAFC] p-4 sm:p-6 lg:flex-row lg:gap-6 dark:bg-[#060911]">
      {/* Left: Video Configuration Form */}
      <div className="w-full shrink-0 lg:w-96">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1320]">
          <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Studio de Création Vidéo
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Storyboard structuré par IA, scènes animées avec vos images et export réel WebM.
          </p>

          <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-[#080C15] dark:text-slate-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-500" />
            <span>
              <strong>Rendu Canvas 2D + WebM local :</strong> anime textes, transitions et vos
              images directement dans le navigateur (sans rendu vidéo IA photoréaliste type Veo).
            </span>
          </div>

          <form onSubmit={handleGenerate} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Description de la vidéo
              </label>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ex. : Film de présentation pour une marque de vanille artisanale malgache, ambiance dorée et narration élégante…"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                IA réalisatrice &amp; vitesse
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
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Direction artistique
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {VIDEO_STYLES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStyle(item.id)}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      style === item.id
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Format
                </span>
                <div className="mt-1.5 flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                  {(['16:9', '9:16'] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`flex-1 rounded-md py-1.5 text-xs font-medium tabular-nums transition-colors ${
                        aspectRatio === ratio
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Durée cible
                </label>
                <select
                  value={durationSeconds}
                  onChange={(e) => setDurationSeconds(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 tabular-nums focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value={8}>8 secondes</option>
                  <option value={12}>12 secondes</option>
                  <option value={16}>16 secondes</option>
                  <option value={20}>20 secondes</option>
                </select>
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
                  <span>Réalisation en cours…</span>
                </>
              ) : (
                <>
                  <Video className="h-4 w-4" />
                  <span>Générer la vidéo</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Exemples rapides
            </span>
            <div className="mt-2 space-y-1.5">
              {QUICK_BRIEFS.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setPrompt(b)}
                  className="block w-full rounded-lg px-2.5 py-2 text-left text-xs text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/70"
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          {savedVideos.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Projets vidéo récents ({savedVideos.length})</span>
              </div>
              <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
                {savedVideos.map((vid) => (
                  <div
                    key={vid.id}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                      project?.id === vid.id
                        ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200'
                        : 'hover:bg-slate-100 text-slate-700 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setProject(vid);
                        setSelectedSceneIndex(0);
                        setElapsedSec(0);
                        setIsPlaying(false);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-medium">{vid.title}</div>
                      <div className="truncate text-[10px] text-slate-400">
                        {vid.scenes.length} scènes · {vid.totalDurationSec}s · {vid.aspectRatio}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedVideo(vid.id)}
                      aria-label="Supprimer la vidéo"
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

      {/* Right: Video Preview Canvas & Scene Timeline */}
      <div className="mt-6 flex min-w-0 flex-1 flex-col gap-4 lg:mt-0">
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {project ? project.title : 'Lecteur Studio'}
              </h2>
              <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {project
                  ? `${project.scenes.length} scènes · ${project.totalDurationSec}s · ${project.aspectRatio}`
                  : 'Aperçu temps réel 30 ips · Export WebM'}
              </p>
            </div>

            {project && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (elapsedSec >= project.totalDurationSec) setElapsedSec(0);
                    setIsPlaying((p) => !p);
                  }}
                  disabled={isExporting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{isPlaying ? 'Pause' : 'Lire'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setElapsedSec(0);
                    setIsPlaying(true);
                  }}
                  disabled={isExporting}
                  title="Rejouer depuis le début"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleToggleVoiceover}
                  disabled={isExporting || isLoadingVoice}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {isLoadingVoice ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : isSpeakingVoice ? (
                    <Square className="h-3 w-3 text-rose-600" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                  <span>{isSpeakingVoice ? 'Couper voix' : 'Voix off IA'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportWebM}
                  disabled={isExporting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  {isExporting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Exportation…</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span>Télécharger (.webm)</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Canvas / Showcase Frame */}
          <div className="relative flex items-center justify-center overflow-hidden rounded-lg bg-slate-950">
            {project ? (
              <canvas
                ref={canvasRef}
                width={canvasWidth}
                height={canvasHeight}
                className={`max-h-[460px] w-auto object-contain ${
                  project.aspectRatio === '9:16' ? 'aspect-[9/16]' : 'aspect-video w-full'
                }`}
              />
            ) : (
              <div className="relative aspect-video w-full overflow-hidden">
                {!posterFailed ? (
                  <img
                    src="/src/assets/images/studio_video_showcase_1795965826787.jpg"
                    alt="Aperçu du studio vidéo Kintana AI"
                    referrerPolicy="no-referrer"
                    onError={() => setPosterFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950">
                    <Film className="h-12 w-12 text-slate-400" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex flex-col justify-end p-6">
                  <div className="text-xs font-medium text-blue-300">
                    Prêt pour la réalisation
                  </div>
                  <div className="mt-1 font-display text-xl font-semibold text-white">
                    Décrivez votre concept à gauche pour assembler automatiquement les scènes
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Scrubber + Scene Strip */}
          {project && (
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-3">
                <span className="w-12 text-xs font-mono text-slate-500 tabular-nums dark:text-slate-400">
                  {elapsedSec.toFixed(1)}s
                </span>
                <input
                  type="range"
                  min={0}
                  max={project.totalDurationSec}
                  step={0.1}
                  value={elapsedSec}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setElapsedSec(Number(e.target.value));
                  }}
                  className="h-1.5 flex-1 cursor-pointer accent-blue-600"
                />
                <span className="w-12 text-right text-xs font-mono text-slate-500 tabular-nums dark:text-slate-400">
                  {project.totalDurationSec.toFixed(1)}s
                </span>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {project.scenes.map((sc, idx) => {
                  const isCurrent = activeSceneInfo?.index === idx || selectedSceneIndex === idx;
                  let startAt = 0;
                  for (let k = 0; k < idx; k++) startAt += project.scenes[k].durationSec;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setSelectedSceneIndex(idx);
                        setElapsedSec(startAt + 0.05);
                      }}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        isCurrent
                          ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                          : 'border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        <span>Scène {idx + 1}</span>
                        <span>{sc.durationSec}s</span>
                      </div>
                      <div className="mt-1 truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {sc.title}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {sc.kineticHeadline}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Per-Scene Editor Controls */}
              {selectedScene && (
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 dark:border-slate-800 dark:bg-[#080C15]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                      <Sliders className="h-3.5 w-3.5 text-blue-500" />
                      <span>
                        Éditeur Scène {selectedSceneIndex + 1} · {selectedScene.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        ref={sceneImageInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleSceneImageUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => sceneImageInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <ImagePlus className="h-3.5 w-3.5 text-blue-500" />
                        <span>
                          {selectedScene.imageDataUrl ? 'Changer l’image' : 'Ajouter une image'}
                        </span>
                      </button>
                      {selectedScene.imageDataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateScene(selectedSceneIndex, { imageDataUrl: undefined })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400"
                        >
                          <X className="h-3 w-3" />
                          <span>Retirer</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Titre affiché à l’écran
                      </label>
                      <input
                        type="text"
                        value={selectedScene.kineticHeadline}
                        onChange={(e) =>
                          handleUpdateScene(selectedSceneIndex, {
                            kineticHeadline: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Sous-titre narration
                      </label>
                      <input
                        type="text"
                        value={selectedScene.subtitle}
                        onChange={(e) =>
                          handleUpdateScene(selectedSceneIndex, { subtitle: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Durée ({selectedScene.durationSec}s)
                      </label>
                      <input
                        type="range"
                        min={2}
                        max={10}
                        step={1}
                        value={selectedScene.durationSec}
                        onChange={(e) =>
                          handleUpdateScene(selectedSceneIndex, {
                            durationSec: Number(e.target.value),
                          })
                        }
                        className="mt-2 w-full accent-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Transition
                      </label>
                      <select
                        value={selectedScene.transition ?? 'fade'}
                        onChange={(e) =>
                          handleUpdateScene(selectedSceneIndex, {
                            transition: e.target.value as VideoSceneTransition,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                      >
                        <option value="fade">Fondu</option>
                        <option value="slide">Glissement</option>
                        <option value="zoom">Zoom d’entrée</option>
                        <option value="none">Aucune</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Caméra
                      </label>
                      <select
                        value={selectedScene.cameraMotion}
                        onChange={(e) =>
                          handleUpdateScene(selectedSceneIndex, {
                            cameraMotion: e.target.value as CameraMotion,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                      >
                        <option value="zoom-in">Zoom avant</option>
                        <option value="pan-left">Panoramique gauche</option>
                        <option value="pan-right">Panoramique droite</option>
                        <option value="orbit">Orbite douce</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Effet visuel
                      </label>
                      <select
                        value={selectedScene.visualType}
                        onChange={(e) =>
                          handleUpdateScene(selectedSceneIndex, {
                            visualType: e.target.value as SceneVisualType,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1320] dark:text-white"
                      >
                        <option value="particles">Particules</option>
                        <option value="waves">Ondes</option>
                        <option value="geometric">Géométrie</option>
                        <option value="horizon">Horizon</option>
                        <option value="typography">Grille épurée</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
