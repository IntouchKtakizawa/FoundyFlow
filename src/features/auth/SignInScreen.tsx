import { useState } from 'react';
import { FlaskConical, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { describeAuthError, signInWithGoogle } from '../../lib/firebase';
import { APP_VERSION, TAGLINE } from '../../lib/version';
import { Button, ErrorNote } from '../../components/ui';
import { LogoMark, Wordmark } from '../../components/Logo';

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

const POINTS = [
  { icon: RefreshCw, text: 'Your ledger syncs across your phone, tablet and computer, and keeps working offline.' },
  { icon: ShieldCheck, text: 'Only your Google account can read your records. FoundyFlow never asks for bank logins, PINs or OTPs.' },
  { icon: Lock, text: 'Records are stored in Google Firebase. They are encrypted in transit and at rest by Google, but not end-to-end encrypted.' },
];

function Points() {
  return POINTS.map((p) => (
    <li key={p.text} className="flex gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-wash text-orange-text">
        <p.icon className="size-[1.125rem]" aria-hidden />
      </span>
      <span className="min-w-0 text-muted">{p.text}</span>
    </li>
  ));
}

export function SignInScreen({ initialError, onDemo }: { initialError: string | null; onDemo: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8">
      <main className="grid w-full max-w-md items-center gap-8 lg:max-w-4xl lg:grid-cols-2 lg:gap-16">
        <div>
          <LogoMark className="mb-5 size-14" />
          <h1 className="text-4xl font-bold lg:text-5xl">
            <Wordmark />
          </h1>
          <p className="mt-2 text-lg text-muted">{TAGLINE}</p>
          <ul className="mt-8 hidden space-y-5 text-sm leading-relaxed lg:block">
            <Points />
          </ul>
        </div>
        <div className="card print-shadow p-6 sm:p-8">
          <h2 className="text-xl font-semibold">Sign in to your ledger</h2>
          <p className="mt-1 text-sm text-muted">Use the same Google account on every device.</p>
          {error && (
            <div className="mt-5">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
          <Button
            variant="primary"
            className="mt-6 min-h-12 w-full"
            loading={busy}
            icon={<span className="rounded-full bg-white p-0.5"><GoogleG /></span>}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await signInWithGoogle();
              } catch (e) {
                setError(describeAuthError(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Continue with Google
          </Button>
          <div className="my-5 flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-rule" /> or <span className="h-px flex-1 bg-rule" />
          </div>
          <Button className="min-h-11 w-full" icon={<FlaskConical className="size-4" aria-hidden />} onClick={onDemo}>
            Explore the demo
          </Button>
          <p className="mt-2 text-center text-xs text-muted">Demo mode uses synthetic data stored only in this browser.</p>
          <ul className="mt-6 space-y-4 border-t border-rule pt-5 text-sm leading-relaxed lg:hidden">
            <Points />
          </ul>
        </div>
        <p className="text-xs text-muted lg:col-span-2">DevFoundy · v{APP_VERSION}</p>
      </main>
    </div>
  );
}
