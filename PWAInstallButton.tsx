import React, { useState } from 'react';
import { CheckCircle2, Download, Smartphone, WifiOff } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  onOpenDeployStore?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  onOpenDeployStore,
}) => {
  const { canInstall, isInstalled, isOnline, promptInstall } = usePWAInstall();
  const [hint, setHint] = useState<string | null>(null);

  const handleClick = async () => {
    const result = await promptInstall();
    if (result === 'unavailable') {
      if (onOpenDeployStore) {
        onOpenDeployStore();
      } else {
        setHint('Sur Android Chrome : Menu (⋮) → Installer l’application.');
        setTimeout(() => setHint(null), 4000);
      }
    }
  };

  return (
    <div className="flex items-center gap-2">
      {!isOnline && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 whitespace-nowrap dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
          <WifiOff className="h-3 w-3" />
          <span>Hors ligne</span>
        </span>
      )}

      {isInstalled ? (
        <span className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 whitespace-nowrap dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          <span>App installée</span>
        </span>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          title={
            canInstall
              ? 'Installer Kintana AI sur votre téléphone ou ordinateur'
              : 'Installer sur Android / Déployer sur Play Store'
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {canInstall ? (
            <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          ) : (
            <Smartphone className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          )}
          {!compact && <span>{canInstall ? 'Installer l’app' : 'App Android'}</span>}
        </button>
      )}

      {hint && (
        <span className="text-[11px] text-slate-500 dark:text-slate-400">{hint}</span>
      )}
    </div>
  );
};
