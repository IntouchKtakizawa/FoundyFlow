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
import { LogoMark, Wordmark } from './Logo';
import { Modal } from './Modal';
import { DateRangePicker } from './DateRangePicker';

export const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, key: 'o', group: 'Money' },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight, key: 't', group: 'Money' },
  { to: '/accounts', label: 'Accounts', icon: Landmark, key: 'a', group: 'Money' },
  { to: '/budgets', label: 'Budgets', icon: Target, key: 'b', group: 'Plan' },
  { to: '/recurring', label: 'Recurring', icon: CalendarClock, key: 'r', group: 'Plan' },
  { to: '/analytics', label: 'Analytics', icon: ChartColumn, key: 'y', group: 'Insights' },
  { to: '/reports', label: 'Reports', icon: FileText, key: 'p', group: 'Insights' },
  { to: '/audit', label: 'Audit Centre', icon: ShieldCheck, key: 'u', group: 'Insights' },
  { to: '/settings', label: 'Settings', icon: Settings, key: 's', group: 'App' },
] as const;

type NavItem = (typeof NAV)[number];
const GROUPS = ['Money', 'Plan', 'Insights', 'App'] as const;
/** Phone bottom bar: two links, the Add button, one link, More. */
const MOBILE_LEFT = ['/', '/transactions'];
const MOBILE_RIGHT = ['/accounts'];
const SHOW_RANGE = ['/', '/analytics', '/transactions'];

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark className="size-7" title={collapsed ? 'FoundyFlow' : undefined} />
      {!collapsed && (
        <div className="leading-tight">
          <p><Wordmark /></p>
          <p className="text-[0.6875rem] text-muted">by DevFoundy</p>
        </div>
      )}
    </div>
  );
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return matches;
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
      <Button size="sm" className="w-full" onClick={() => void exitDemo()} aria-label={collapsed ? 'Exit demo' : undefined} title="Leave demo mode and delete demo data">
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

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle?: () => void }) {
  const { outstanding } = useAudit();
  return (
    <aside
      className={cx(
        'no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-rule bg-paper transition-[width] duration-200 md:flex',
        collapsed ? 'w-[4.5rem]' : 'w-60',
      )}
    >
      <div className={cx('flex h-14 shrink-0 items-center px-3', collapsed ? 'justify-center' : 'justify-between pl-4')}>
        <Brand collapsed={collapsed} />
        {!collapsed && onToggle && (
          <IconButton label="Collapse sidebar" className="text-muted" onClick={onToggle}>
            <PanelLeftClose className="size-4" />
          </IconButton>
        )}
      </div>
      {collapsed && onToggle && (
        <div className="flex justify-center">
          <IconButton label="Expand sidebar" className="text-muted" onClick={onToggle}>
            <PanelLeftOpen className="size-4" />
          </IconButton>
        </div>
      )}
      <nav className="flex-1 overflow-y-auto px-3 py-2" aria-label="Primary">
        {GROUPS.map((group, gi) => (
          <div key={group} className={cx(gi > 0 && (collapsed ? 'mt-2 border-t border-rule pt-2' : 'mt-4'))}>
            {!collapsed && group !== 'App' && <p className="mb-1 px-2.5 text-xs font-medium text-muted">{group}</p>}
            <ul className="space-y-0.5" aria-label={group}>
              {NAV.filter((n) => n.group === group).map((n) => (
                <li key={n.to}>
                  <NavLink
                    to={n.to}
                    end={n.to === '/'}
                    title={collapsed ? n.label : undefined}
                    aria-label={collapsed ? n.label : undefined}
                    className={({ isActive }) =>
                      cx(
                        'relative flex min-h-10 items-center gap-3 rounded-[10px] border px-2.5 text-sm transition-colors',
                        collapsed && 'justify-center',
                        isActive
                          ? 'border-rule bg-surface font-semibold text-ink shadow-[var(--shadow-card)] [&>svg]:text-orange-text'
                          : 'border-transparent text-muted hover:bg-surface-2 hover:text-ink',
                      )
                    }
                  >
                    <n.icon className="size-[1.125rem] shrink-0" aria-hidden />
                    {!collapsed && <span className="flex-1 truncate">{n.label}</span>}
                    {n.to === '/audit' && outstanding.length > 0 && (
                      <>
                        <span
                          className={cx('tnum rounded-full bg-bad-wash px-1.5 text-xs font-semibold text-bad', collapsed && 'sr-only')}
                          aria-label={`${outstanding.length} outstanding findings`}
                        >
                          {outstanding.length}
                        </span>
                        {collapsed && <span aria-hidden className="absolute right-2 top-2 size-2 rounded-full bg-bad" />}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="space-y-3 border-t border-rule p-3">
        <div className={cx('flex items-center', collapsed ? 'justify-center' : 'justify-between')}>
          <SyncIndicator compact={collapsed} />
          {!collapsed && <span className="text-xs text-muted">v{APP_VERSION}</span>}
        </div>
        <UserBlock collapsed={collapsed} />
      </div>
    </aside>
  );
}

const barItem = 'relative flex h-16 w-full cursor-pointer flex-col items-center justify-center gap-1 text-[0.6875rem] focus-visible:-outline-offset-2';

function BarLink({ item }: { item: NavItem }) {
  return (
    <li>
      <NavLink to={item.to} end={item.to === '/'} className={({ isActive }) => cx(barItem, isActive ? 'font-semibold text-ink [&>svg]:text-orange-text' : 'text-muted')}>
        <item.icon className="size-[1.375rem]" aria-hidden />
        {item.label}
      </NavLink>
    </li>
  );
}

function MobileNav() {
  const { pathname } = useLocation();
  const { outstanding } = useAudit();
  const editor = useEditor();
  // The sheet is tied to the route it was opened on, so navigating closes it.
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const moreOpen = moreFor === pathname;
  const close = () => setMoreFor(null);
  const inBar = [...MOBILE_LEFT, ...MOBILE_RIGHT];
  const more = NAV.filter((n) => !inBar.includes(n.to));
  const moreActive = more.some((n) => pathname.startsWith(n.to));
  return (
    <>
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Primary">
        <ul className="grid grid-cols-5">
          {NAV.filter((n) => MOBILE_LEFT.includes(n.to)).map((n) => (
            <BarLink key={n.to} item={n} />
          ))}
          <li className="flex justify-center">
            <button
              type="button"
              aria-label="Add transaction"
              onClick={() => editor.open()}
              className="-mt-5 flex size-14 cursor-pointer items-center justify-center rounded-full border-4 border-paper bg-orange text-[#1c1b1f] shadow-[var(--shadow-pop)] transition-transform box-content active:scale-95"
            >
              <Plus className="size-6" strokeWidth={2.5} aria-hidden />
            </button>
          </li>
          {NAV.filter((n) => MOBILE_RIGHT.includes(n.to)).map((n) => (
            <BarLink key={n.to} item={n} />
          ))}
          <li>
            <button
              type="button"
              className={cx(barItem, moreActive ? 'font-semibold text-ink [&>svg]:text-orange-text' : 'text-muted')}
              onClick={() => setMoreFor(pathname)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
            >
              <Menu className="size-[1.375rem]" aria-hidden />
              More
              {outstanding.length > 0 && <span role="img" className="absolute right-[30%] top-2.5 size-2 rounded-full bg-bad" aria-label="Outstanding findings" />}
            </button>
          </li>
        </ul>
      </nav>
      <Modal open={moreOpen} onClose={close} title="More" size="sm" sheet>
        <ul className="grid grid-cols-2 gap-2">
          {more.map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                onClick={close}
                className={({ isActive }) =>
                  cx('flex min-h-14 items-center gap-2.5 rounded-xl border px-3 text-sm font-medium', isActive ? 'border-orange-text bg-wash' : 'border-rule hover:bg-surface-2')
                }
              >
                <n.icon className="size-[1.125rem] shrink-0 text-orange-text" aria-hidden />
                <span className="flex-1">{n.label}</span>
                {n.to === '/audit' && outstanding.length > 0 && (
                  <span className="tnum rounded-full bg-bad-wash px-1.5 text-xs font-semibold text-bad">{outstanding.length}</span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-3 border-t border-rule pt-3">
          <div className="flex items-center justify-between">
            <SyncIndicator />
            <span className="text-xs text-muted">FoundyFlow v{APP_VERSION}</span>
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
    ['E', 'Edit the focused transaction'],
    ['D', 'Duplicate the focused transaction'],
    ['↑ ↓', 'Move between transactions'],
    ['Ctrl/⌘ Enter', 'Save in the editor'],
    ['Ctrl/⌘ Shift Enter', 'Save and add another'],
    ['Esc', 'Close dialogs'],
    ...NAV.map((n) => [`G then ${n.key.toUpperCase()}`, `Go to ${n.label}`] as [string, string]),
  ];
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" size="sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt>
              <kbd className="chip border-rule-strong font-mono">{k}</kbd>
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
  const { mode } = useStoreContext();
  // Tablets get the icon rail without overwriting the saved desktop preference.
  const tablet = useMediaQuery('(min-width: 48rem) and (max-width: 63.99rem)');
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
      <Sidebar collapsed={tablet || collapsed} onToggle={tablet ? undefined : () => setCollapsed((c) => !c)} />
      <div className="flex min-w-0 flex-1 flex-col">
        {mode === 'demo' && (
          <div className="no-print border-b border-warn bg-warn-wash px-4 py-1.5 text-center text-xs text-warn" role="note">
            Demo mode: everything here is synthetic sample data, stored separately from your real records.
          </div>
        )}
        <header className="no-print sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-rule bg-paper px-3 sm:px-5 lg:px-8">
          <div className="md:hidden">
            <Brand collapsed />
          </div>
          <p className="truncate font-semibold md:hidden">{current?.label ?? 'FoundyFlow'}</p>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {SHOW_RANGE.includes(pathname) && <DateRangePicker />}
            <span className="md:hidden">
              <SyncIndicator compact />
            </span>
            <IconButton label="Keyboard shortcuts" className="hidden text-muted md:inline-flex" onClick={() => setHelp(true)}>
              <Keyboard className="size-4" />
            </IconButton>
            <Button variant="primary" className="hidden md:inline-flex" icon={<Plus className="size-4" aria-hidden />} onClick={() => editor.open()} aria-keyshortcuts="n" title="New transaction (N)">
              Add
            </Button>
          </div>
        </header>
        <main id="main" className="print-area mx-auto w-full max-w-7xl flex-1 px-3 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-5 sm:px-5 md:pb-10 lg:px-8 lg:pt-7">
          {children}
        </main>
      </div>
      <MobileNav />
      <ShortcutsHelp open={help} onClose={() => setHelp(false)} />
    </div>
  );
}
