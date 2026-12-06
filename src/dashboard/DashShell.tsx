import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Asleep, Light, Notification, Search } from '@carbon/icons-react';
import { useMillState, useNow, useSession, useTheme, useUser } from '../store/store';
import { isEscalated } from '../engine/selectors';
import { useLive } from '../store/live';
import { cx } from '../ui/primitives';
import { ROLE_WORD } from '../app/Person';
import { SimulatorDock } from '../demo/Simulator';


type Role = 'supervisor' | 'qc' | 'plant';
/** roles: who sees the item in the sidebar. Left out = everyone. */
const NAV: { group: string; items: { to: string; label: string; end?: boolean; roles?: Role[] }[] }[] = [
  {
    group: 'Alerts',
    items: [
      { to: '/dashboard', label: 'Overview', end: true },
      { to: '/dashboard/tickets', label: 'History' },
      { to: '/dashboard/messages', label: 'Messages' },
    ],
  },
  {
    group: 'Setup',
    items: [
      { to: '/dashboard/rules', label: 'Rules' },
      { to: '/dashboard/report', label: 'Monthly report', roles: ['qc', 'plant'] },
      { to: '/dashboard/account', label: 'Account' },
    ],
  },
];

/** True when the dashboard is shown inside the jury demo page. */
export const InDemo = createContext(false);

export function DashShell() {
  const inDemo = useContext(InDemo);
  const surfaceTheme = useTheme('dash');
  const s = useMillState();
  const now = useNow();
  const user = useUser('dash');
  const live = s.tickets.filter((t) => t.status !== 'closed' && t.status !== 'fixed');
  const urgent = live.some((t) => t.severity === 'critical' || isEscalated(t, now));
  const items = NAV.flatMap((g) => g.items).filter((n) => !n.roles || n.roles.includes(user.role as Role));

  return (
    <div data-theme={surfaceTheme} className="dash flex min-h-dvh flex-col bg-surface text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[var(--z-toast)] focus:rounded-[10px] focus:bg-raised focus:p-3">
        Skip to content
      </a>
      <header className="no-print sticky top-0 z-[var(--z-dock)] flex items-center gap-4 bg-surface/90 px-6 py-4 backdrop-blur-md">
        <NavLink to="/dashboard" className="flex shrink-0 items-center gap-2.5">
          <span className="relative grid size-9 place-items-center overflow-hidden rounded-full bg-[conic-gradient(from_200deg,var(--brand),var(--v5),var(--brand))]" aria-hidden>
            <span className="size-3.5 rounded-full bg-surface" />
          </span>
          <span className="text-[19px] font-semibold tracking-[-0.02em]">QC Alert</span>
        </NavLink>
        <nav aria-label="Dashboard" className="mx-auto flex min-w-0 items-center gap-1.5 overflow-x-auto">
          {items.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cx(
                  'flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-5 text-[14px] transition-colors',
                  isActive ? 'bg-ink font-medium text-surface' : 'bg-raised text-muted hover:text-ink',
                )
              }
            >
              {n.label}
              {n.to === '/dashboard' && live.length > 0 && (
                <span className={cx('grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold', urgent ? 'bg-critical text-on-critical' : 'bg-[var(--lime)] text-[var(--on-lime)]')}>{live.length}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <TopActions live={live.length} urgent={urgent} />
      </header>
      <main id="main" className={cx('min-w-0 flex-1 px-6 pt-4', inDemo ? 'pb-28' : 'pb-10')}>
        {/* One centred column for every page. Keyed by person so a switch always draws that person's page fresh. */}
        <div key={user.id} className="mx-auto w-full max-w-[1240px] [&>*]:mx-auto">
          <Outlet />
        </div>
      </main>
      {inDemo && (
        <div className="fixed bottom-4 left-4 z-[var(--z-dock)] w-[230px]">
          <SimulatorDock />
        </div>
      )}
    </div>
  );
}

/** Round buttons on the right: frame search, live room, alerts, day/night, and the person menu. */
function TopActions({ live, urgent }: { live: number; urgent: boolean }) {
  const s = useMillState();
  const user = useUser('dash');
  const nav = useNavigate();
  const { theme, setTheme, setUser } = useSession();
  const [search, setSearch] = useState(false);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [menu]);
  const go = () => {
    const n = q.trim().replace(/\D/g, '');
    if (n) nav(`/dashboard/tickets?frame=RF-${n.padStart(2, '0')}&tab=all`);
    setQ('');
    setSearch(false);
  };
  const round = 'grid size-10 shrink-0 place-items-center rounded-full bg-raised text-ink transition-colors hover:bg-sunken';
  return (
    <div className="flex shrink-0 items-center gap-2">
      {search ? (
        <label className="anim-fade relative flex h-10 w-56 items-center">
          <Search size={16} className="pointer-events-none absolute left-3.5 text-muted" />
          <input
            id="quick-search"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => (e.key === 'Enter' ? go() : e.key === 'Escape' && setSearch(false))}
            onBlur={() => !q && setSearch(false)}
            placeholder="Frame number, e.g. 12"
            className="h-full w-full rounded-full bg-raised pr-4 pl-10 text-[14px] outline-none placeholder:text-[var(--neutral-state)] focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
          />
        </label>
      ) : (
        <button type="button" aria-label="Find a frame" onClick={() => setSearch(true)} className={round}>
          <Search size={18} />
        </button>
      )}
      <LivePill />
      <NavLink to="/dashboard/tickets" aria-label={`${live} open tickets`} className={cx(round, 'relative')}>
        <Notification size={18} />
        {live > 0 && <span className={cx('absolute top-2 right-2.5 size-2 rounded-full', urgent ? 'bg-critical' : 'bg-[var(--lime)]')} />}
      </NavLink>
      <button type="button" aria-label={theme.dash === 'night' ? 'Day theme' : 'Night theme'} onClick={() => setTheme('dash', theme.dash === 'night' ? 'day' : 'night')} className={round}>
        {theme.dash === 'night' ? <Light size={18} /> : <Asleep size={18} />}
      </button>
      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          aria-expanded={menu}
          aria-haspopup="listbox"
          aria-label={`${user.name}, ${ROLE_WORD[user.role]}. Switch person`}
          className="grid size-10 place-items-center rounded-full bg-[linear-gradient(135deg,var(--brand),var(--v5))] text-[13px] font-semibold text-white"
        >
          {user.name.split(' ').map((p) => p[0]).join('')}
        </button>
        {menu && (
          <ul className="anim-fade absolute top-full right-0 z-[var(--z-sheet)] mt-2 flex w-60 flex-col rounded-[18px] border border-line bg-raised p-1.5 shadow-sheet">
            <li className="px-3 pt-2 pb-1 text-[11px] text-muted">Switch person</li>
            {['priya', 'mohit', 'krish'].map((id) => {
              const u = s.users.find((x) => x.id === id)!;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => {
                      setUser('dash', id);
                      setMenu(false);
                      // A new person starts on their own overview, not on the last person's page.
                      nav('/dashboard');
                    }}
                    className={cx('flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left hover:bg-sunken', u.id === user.id && 'bg-sunken')}
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sunken text-[11px] font-semibold">{u.name.split(' ').map((p) => p[0]).join('')}</span>
                    <span className="min-w-0 flex-1">
                      <span className="t-small-strong block truncate">{u.name}</span>
                      <span className="t-small block text-muted">{ROLE_WORD[u.role]}</span>
                    </span>
                    {u.id === user.id && <span className="size-2 rounded-full bg-[var(--lime)]" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex items-end justify-between gap-4">
      <div>
        <h1 className="t-page">{title}</h1>
        {sub && <p className="t-small mt-1 text-muted">{sub}</p>}
      </div>
      {actions}
    </header>
  );
}


/** Shows when this laptop is in a jury room, and how many devices are with it. */
function LivePill() {
  const { room, state, peers } = useLive();
  if (!room) return null;
  return (
    <NavLink to="/jury" className={cx('t-small-strong flex h-10 shrink-0 items-center gap-2 rounded-full px-4', state === 'live' ? 'bg-ok-soft text-ok' : 'bg-critical-soft text-critical')}>
      <span className={cx('size-2 rounded-full', state === 'live' ? 'bg-ok' : 'bg-critical')} />
      {state === 'live' ? `Live · ${peers.length} device${peers.length === 1 ? '' : 's'}` : state === 'connecting' ? 'Connecting' : 'Offline'}
    </NavLink>
  );
}

