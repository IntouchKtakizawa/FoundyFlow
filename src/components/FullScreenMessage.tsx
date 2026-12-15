import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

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
      <img src={`${import.meta.env.BASE_URL}mark.svg`} alt="" className="size-10 rounded-[2px]" width={40} height={40} />
      <div className="flex items-center gap-2">
        {busy && <Loader2 className="size-4 animate-spin text-muted" aria-hidden />}
        <p className="font-medium">{title}</p>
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
