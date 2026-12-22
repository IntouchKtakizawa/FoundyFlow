/** Lightweight toasts with an optional action (used for Undo). */
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, X } from 'lucide-react';

interface Toast {
  id: number;
  message: string;
  tone: 'ok' | 'error';
  action?: { label: string; run: () => void };
}

interface ToastApi {
  success: (message: string, action?: Toast['action']) => void;
  error: (message: string) => void;
}

const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useToast outside ToastProvider');
  return c;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = ++seq.current;
      setToasts((list) => [...list.slice(-3), { ...t, id }]);
      setTimeout(() => dismiss(id), t.action ? 8000 : 4000);
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(
    () => ({
      success: (message, action) => push({ message, tone: 'ok', action }),
      error: (message) => push({ message, tone: 'error' }),
    }),
    [push],
  );
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-3 md:bottom-6" aria-live="polite" role="status">
        {toasts.map((t) => (
          <div key={t.id} className="card toast-enter pointer-events-auto flex w-full max-w-md items-center gap-3 py-2.5 pl-4 pr-2.5 text-sm print-shadow">
            {t.tone === 'ok' ? <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden /> : <CircleAlert className="size-4 shrink-0 text-bad" aria-hidden />}
            <span className="min-w-0 flex-1">{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button type="button" aria-label="Dismiss" className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink" onClick={() => dismiss(t.id)}>
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
