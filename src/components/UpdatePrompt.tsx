/** Registers the service worker and offers a reload when a new version is ready. */
import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, WifiOff } from 'lucide-react';

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });
  // The "ready offline" note is informational: dismiss it on its own so it never
  // sits over the header on small screens. "Update available" stays until answered.
  useEffect(() => {
    if (!offlineReady || needRefresh) return;
    const t = setTimeout(() => setOfflineReady(false), 4000);
    return () => clearTimeout(t);
  }, [offlineReady, needRefresh, setOfflineReady]);
  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-3" role="status" aria-live="polite">
      <div className="card print-shadow pointer-events-auto flex w-full max-w-md items-center gap-3 px-3 py-2.5 text-sm">
        {needRefresh ? <RefreshCw className="size-4 text-orange-text" aria-hidden /> : <WifiOff className="size-4 text-ok" aria-hidden />}
        <span className="flex-1">{needRefresh ? 'A new version of FoundyFlow is available.' : 'FoundyFlow is ready to work offline.'}</span>
        {needRefresh && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void updateServiceWorker(true)}>
            Update
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            setNeedRefresh(false);
            setOfflineReady(false);
          }}
        >
          {needRefresh ? 'Later' : 'OK'}
        </button>
      </div>
    </div>
  );
}
