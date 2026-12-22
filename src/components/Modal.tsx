/**
 * Accessible modal built on the native <dialog> element: focus is trapped and
 * restored by the browser, Esc closes, and the backdrop click closes.
 */
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button, IconButton, cx } from './ui';

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  description,
  sheet,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  description?: string;
  /** Below the `sm` breakpoint, present as a bottom sheet instead of a centred dialog. */
  sheet?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby={titleId}
      className={cx(
        'card m-auto w-[calc(100%-1.5rem)] max-h-[calc(100dvh-1.5rem)] overflow-hidden p-0 text-ink backdrop:bg-black/45',
        size === 'sm' ? 'max-w-md' : size === 'lg' ? 'max-w-3xl' : 'max-w-xl',
        sheet ? 'modal-sheet' : 'modal-dialog',
        className,
      )}
    >
      {open && (
        <div className={cx('flex flex-col', sheet ? 'max-h-[calc(100dvh-1.5rem)] max-sm:max-h-[90dvh]' : 'max-h-[calc(100dvh-1.5rem)]')}>
          {sheet && <span aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-rule sm:hidden" />}
          <header className={cx('flex justify-between gap-3 border-b border-rule px-5 py-3.5', description ? 'items-start' : 'items-center')}>
            <div>
              <h2 id={titleId} className="text-lg font-semibold leading-7">
                {title}
              </h2>
              {description && <p className="text-sm text-muted">{description}</p>}
            </div>
            <IconButton label="Close" onClick={onClose}>
              <X className="size-4" />
            </IconButton>
          </header>
          <div className="overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-rule px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

/** Confirmation for destructive or irreversible actions. Optional typed confirmation. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'Confirm',
  danger,
  requireText,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  requireText?: string;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setTyped('');
    setError(null);
    onClose();
  };
  const blocked = !!requireText && typed.trim() !== requireText;
  return (
    <Modal
      open={open}
      onClose={busy ? () => undefined : close}
      title={title}
      size="sm"
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
            disabled={blocked}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
                close();
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Something went wrong.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {children}
        {requireText && (
          <label className="block">
            <span className="text-xs text-muted">
              Type <strong className="font-mono text-ink">{requireText}</strong> to confirm
            </span>
            <input className="field mt-1" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}
      </div>
    </Modal>
  );
}
