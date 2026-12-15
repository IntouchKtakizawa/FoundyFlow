/** Registers the service worker and offers a reload when a new version is ready. */
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, WifiOff } from 'lucide-react';

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });
  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="no-print fixed inset-x-0 top-3 z-[60] flex justify-center px-3" role="status" aria-live="polite">
      <div className="card print-shadow flex w-full max-w-md items-center gap-3 px-3 py-2.5 text-sm">
        {needRefresh ? <RefreshCw className="size-4 text-blue" aria-hidden /> : <WifiOff className="size-4 text-ok" aria-hidden />}
        <span className="flex-1">{needRefresh ? 'A new version of FoundyLedger is available.' : 'FoundyLedger is ready to work offline.'}</span>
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
