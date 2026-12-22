import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { LogoMark } from './Logo';

export function FullScreenMessage({
  title,
  children,
  busy,
  action,
}: {
  title: string;
  children?: ReactNode;
  busy?: boolean;
  action?: { label: string; run: () => void };
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center" role={busy ? 'status' : undefined} aria-live="polite">
      <LogoMark className="size-14" />
      <div className="flex items-center gap-2">
        {busy && <Loader2 className="size-4 animate-spin text-muted" aria-hidden />}
        <p className="text-base font-semibold">{title}</p>
      </div>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action && (
        <button type="button" className="btn btn-primary" onClick={action.run}>
          {action.label}
        </button>
      )}
    </div>
  );
}
