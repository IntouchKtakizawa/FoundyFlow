/** Application frame: collapsible desktop sidebar, mobile bottom bar, top bar. */
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import {
  ArrowLeftRight,
  CalendarClock,
  ChartColumn,
  Cloud,
  CloudOff,
  FileText,
  Keyboard,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Target,
  TriangleAlert,
  HardDrive,
  FlaskConical,
  X,
} from 'lucide-react';
import { useAudit, useEditor } from '../app/AppContexts';
import { useStoreContext, useSync } from '../app/StoreContext';
import { APP_VERSION } from '../lib/version';
import { Button, IconButton, cx } from './ui';
import { Modal } from './Modal';
import { DateRangePicker } from './DateRangePicker';

export const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, key: 'o' },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight, key: 't' },
  { to: '/accounts', label: 'Accounts', icon: Landmark, key: 'a' },
  { to: '/analytics', label: 'Analytics', icon: ChartColumn, key: 'y' },
  { to: '/audit', label: 'Audit Centre', icon: ShieldCheck, key: 'u' },
  { to: '/budgets', label: 'Budgets', icon: Target, key: 'b' },
  { to: '/recurring', label: 'Recurring', icon: CalendarClock, key: 'r' },
  { to: '/reports', label: 'Reports', icon: FileText, key: 'p' },
  { to: '/settings', label: 'Settings', icon: Settings, key: 's' },
] as const;

const MOBILE_PRIMARY = ['/', '/transactions', '/accounts', '/audit'];
const SHOW_RANGE = ['/', '/analytics', '/transactions'];

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <img src={`${import.meta.env.BASE_URL}mark.svg`} alt="" className="size-7 shrink-0 rounded-[2px]" width={28} height={28} />
      {!collapsed && (
        <div className="leading-tight">
          <p className="font-semibold tracking-tight">FoundyLedger</p>
          <p className="label !text-[0.625rem]">by DevFoundy</p>
        </div>
      )}
    </div>
  );
}

export function SyncIndicator({ compact }: { compact?: boolean }) {
  const { mode } = useStoreContext();
  const sync = useSync();
  if (mode !== 'cloud') {
    const Icon = mode === 'demo' ? FlaskConical : HardDrive;
    return (
      <span className="chip border-rule text-muted" title={mode === 'demo' ? 'Demo data stays on this device' : 'Stored only on this device'}>
        <Icon className="size-3.5" aria-hidden />
        {!compact && (mode === 'demo' ? 'Demo' : 'This device')}
      </span>
    );
  }
  const map = {
    synced: { icon: Cloud, label: 'Synced', cls: 'text-ok' },
    syncing: { icon: RefreshCw, label: 'Syncing', cls: 'text-blue' },
    offline: { icon: CloudOff, label: 'Offline', cls: 'text-warn' },
    error: { icon: TriangleAlert, label: 'Sync error', cls: 'text-bad' },
    local: { icon: HardDrive, label: 'Local', cls: 'text-muted' },
  } as const;
  const s = map[sync.status];
  const title =
    sync.status === 'offline'
      ? 'Offline: changes are saved on this device and will sync when you reconnect.'
      : sync.status === 'error'
        ? (sync.lastError ?? 'Sync error')
        : sync.status === 'syncing'
          ? 'Sending and receiving changes…'
          : 'All changes are saved to the cloud.';
  return (
    <span className={cx('chip border-rule', s.cls)} title={title} role="status" aria-label={`Sync status: ${s.label}`}>
      <s.icon className={cx('size-3.5', sync.status === 'syncing' && 'animate-spin [animation-duration:2s]')} aria-hidden />
      {!compact && s.label}
    </span>
  );
}

function Avatar() {
  const { user } = useStoreContext();
  const [broken, setBroken] = useState(false);
  if (!user) return null;
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return user.photoURL && !broken ? (
    <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="size-8 rounded-full border border-rule" onError={() => setBroken(true)} />
  ) : (
    <span className="flex size-8 items-center justify-center rounded-full bg-wash text-xs font-semibold text-blue">{initials || '?'}</span>
  );
}

function UserBlock({ collapsed }: { collapsed: boolean }) {
  const { user, mode, signOut, exitDemo } = useStoreContext();
  if (mode === 'demo')
    return (
      <Button size="sm" className="w-full" onClick={() => void exitDemo()} title="Leave demo mode and delete demo data">
        {collapsed ? <X className="size-4" /> : 'Exit demo'}
      </Button>
    );
  if (!user) return null;
  return (
    <div className={cx('flex items-center gap-2', collapsed && 'flex-col')}>
      <Avatar />
      {!collapsed && (
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted">{user.email}</p>
        </div>
      )}
      <IconButton label="Sign out" onClick={() => void signOut()}>
        <LogOut className="size-4" />
      </IconButton>
    </div>
  );
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { outstanding } = useAudit();
  return (
    <aside
      className={cx(
        'no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-rule bg-paper transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[4.25rem]' : 'w-60',
      )}
      aria-label="Primary"
    >
      <div className={cx('flex items-center border-b border-rule px-3 py-3.5', collapsed ? 'justify-center' : 'justify-between')}>
        <Brand collapsed={collapsed} />
        {!collapsed && (
          <IconButton label="Collapse sidebar" onClick={onToggle}>
            <PanelLeftClose className="size-4" />
          </IconButton>
        )}
      </div>
      {collapsed && (
        <div className="flex justify-center py-2">
          <IconButton label="Expand sidebar" onClick={onToggle}>
            <PanelLeftOpen className="size-4" />
          </IconButton>
        </div>
      )}
      <nav className="flex-1 overflow-y-auto px-2 py-2">
        <ul className="space-y-0.5">
          {NAV.map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                end={n.to === '/'}
                title={collapsed ? n.label : undefined}
                className={({ isActive }) =>
                  cx(
                    'flex items-center gap-3 rounded-[3px] px-2.5 py-2 text-sm transition-colors',
                    collapsed && 'justify-center',
                    isActive ? 'bg-wash font-medium text-ink' : 'text-muted hover:bg-surface-2 hover:text-ink',
                  )
                }
              >
                <n.icon className="size-4 shrink-0" aria-hidden />
                {!collapsed && <span className="flex-1">{n.label}</span>}
                {n.to === '/audit' && outstanding.length > 0 && (
                  <span
                    className={cx('tnum rounded-[2px] bg-bad-wash px-1.5 text-xs font-medium text-bad', collapsed && 'sr-only')}
                    aria-label={`${outstanding.length} outstanding findings`}
                  >
                    {outstanding.length}
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="space-y-3 border-t border-rule p-3">
        <div className={cx('flex', collapsed ? 'justify-center' : 'justify-between')}>
          <SyncIndicator compact={collapsed} />
          {!collapsed && <span className="label self-center">v{APP_VERSION}</span>}
        </div>
        <UserBlock collapsed={collapsed} />
      </div>
    </aside>
  );
}

function MobileNav() {
  const { pathname } = useLocation();
  const { outstanding } = useAudit();
  // The sheet is tied to the route it was opened on, so navigating closes it.
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const moreOpen = moreFor === pathname;
  const setMoreOpen = (v: boolean) => setMoreFor(v ? pathname : null);
  const primary = NAV.filter((n) => MOBILE_PRIMARY.includes(n.to));
  const more = NAV.filter((n) => !MOBILE_PRIMARY.includes(n.to));
  return (
    <>
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Primary">
        <ul className="grid grid-cols-5">
          {primary.map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                end={n.to === '/'}
                className={({ isActive }) => cx('relative flex flex-col items-center gap-0.5 py-2 text-[0.6875rem]', isActive ? 'text-blue' : 'text-muted')}
              >
                <n.icon className="size-5" aria-hidden />
                {n.label === 'Audit Centre' ? 'Audit' : n.label}
                {n.to === '/audit' && outstanding.length > 0 && <span className="absolute right-[28%] top-1.5 size-2 rounded-full bg-bad" aria-label="Outstanding findings" />}
              </NavLink>
            </li>
          ))}
          <li>
            <button type="button" className="flex w-full flex-col items-center gap-0.5 py-2 text-[0.6875rem] text-muted" onClick={() => setMoreOpen(true)} aria-haspopup="dialog" aria-expanded={moreOpen}>
              <Menu className="size-5" aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>
      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="More" size="sm">
        <ul className="grid grid-cols-2 gap-2">
          {more.map((n) => (
            <li key={n.to}>
              <NavLink to={n.to} className={({ isActive }) => cx('card flex items-center gap-2 p-3 text-sm', isActive && 'border-blue')}>
                <n.icon className="size-4" aria-hidden />
                {n.label}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-3 border-t border-rule pt-3">
          <div className="flex items-center justify-between">
            <SyncIndicator />
            <span className="label">FoundyLedger v{APP_VERSION}</span>
          </div>
          <UserBlock collapsed={false} />
        </div>
      </Modal>
    </>
  );
}

function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows: [string, string][] = [
    ['N', 'New transaction'],
    ['/', 'Search transactions'],
    ['?', 'Show this help'],
    ['Esc', 'Close dialogs'],
    ...NAV.map((n) => [`G then ${n.key.toUpperCase()}`, `Go to ${n.label}`] as [string, string]),
  ];
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" size="sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt>
              <kbd className="chip font-mono">{k}</kbd>
            </dt>
            <dd className="self-center">{v}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

function useShortcuts(openHelp: () => void) {
  const navigate = useNavigate();
  const editor = useEditor();
  const pendingG = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      if (document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase();
      if (Date.now() - pendingG.current < 1200) {
        pendingG.current = 0;
        const target = NAV.find((n) => n.key === k);
        if (target) {
          e.preventDefault();
          navigate(target.to);
        }
        return;
      }
      if (k === 'g') pendingG.current = Date.now();
      else if (k === 'n') {
        e.preventDefault();
        editor.open();
      } else if (e.key === '/') {
        e.preventDefault();
        navigate('/transactions?focus=search');
      } else if (e.key === '?') {
        e.preventDefault();
        openHelp();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, editor, openHelp]);
}

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('foundyledger.sidebar') === 'collapsed');
  const [help, setHelp] = useState(false);
  const { pathname } = useLocation();
  const editor = useEditor();
  const { mode, user } = useStoreContext();
  useShortcuts(() => setHelp(true));
  useEffect(() => {
    localStorage.setItem('foundyledger.sidebar', collapsed ? 'collapsed' : 'expanded');
  }, [collapsed]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);
  const current = NAV.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)));
  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-surface focus:p-2">
        Skip to content
      </a>
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <div className="flex min-w-0 flex-1 flex-col">
        {mode === 'demo' && (
          <div className="no-print border-b border-warn bg-warn-wash px-4 py-1.5 text-center text-xs text-warn" role="note">
            Demo mode: everything here is synthetic sample data, stored separately from your real records.
          </div>
        )}
        <header className="no-print sticky top-0 z-30 flex items-center gap-2 border-b border-rule bg-paper/95 px-3 py-2.5 backdrop-blur-[2px] sm:px-5">
          <div className="lg:hidden">
            <Brand collapsed />
          </div>
          <p className="truncate font-medium lg:hidden">{current?.label ?? 'FoundyLedger'}</p>
          <div className="ml-auto flex items-center gap-2">
            {SHOW_RANGE.includes(pathname) && <DateRangePicker />}
            <span className="lg:hidden">
              <SyncIndicator compact />
            </span>
            <IconButton label="Keyboard shortcuts" className="hidden lg:inline-flex" onClick={() => setHelp(true)}>
              <Keyboard className="size-4" />
            </IconButton>
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => editor.open()} aria-keyshortcuts="n" title="New transaction (N)">
              <span className="hidden sm:inline">Add</span>
              <span className="sr-only sm:hidden">Add transaction</span>
            </Button>
            {user && (
              <span className="lg:hidden">
                <Avatar />
              </span>
            )}
          </div>
        </header>
        <main id="main" className="print-area mx-auto w-full max-w-7xl flex-1 px-3 pb-28 pt-5 sm:px-5 lg:pb-10">
          {children}
        </main>
      </div>
      <MobileNav />
      <ShortcutsHelp open={help} onClose={() => setHelp(false)} />
    </div>
  );
}
