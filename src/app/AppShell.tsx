import { useEffect, useState } from 'react';
import { NavLink, Outlet, useSearchParams } from 'react-router-dom';
import { Add, Notification, RecentlyViewed } from '@carbon/icons-react';
import { useMillState, useNow, useSession, useTheme, useUser } from '../store/store';
import { fitterJobs, myTickets, pendingRequests } from '../engine/selectors';
import { hhmm, shiftAt } from '../engine/time';
import { cx } from '../ui/primitives';
import { soundReady, unlock } from '../ui/sound';
import { useLive } from '../store/live';
import { LangProvider, translate, useLangStore } from './i18n';
import { TakeoverLayer } from './Takeover';
import { Onboarding, PersonSheet } from './Person';

export function AppShell() {
  return (
    <LangProvider>
      <AppShellInner />
    </LangProvider>
  );
}

function AppShellInner() {
  const lang = useLangStore((x) => x.lang);
  const setLang = useLangStore((x) => x.set);
  const tr = (en: string) => translate(lang, en);
  const theme = useTheme('app');
  const s = useMillState();
  const now = useNow();
  const user = useUser('app');
  const [params] = useSearchParams();
  const setUser = useSession((x) => x.setUser);
  const [ready, setReady] = useState(() => {
    try {
      return localStorage.getItem('qc.app.ready') === '1';
    } catch {
      return true;
    }
  });
  const [sound, setSound] = useState(soundReady());
  const [person, setPerson] = useState(false);
  const live = useLive();

  // In a jury room the phone must not lock mid-demo: keep the screen on while the app is open.
  useEffect(() => {
    if (!live.room || !('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | undefined;
    const take = () => {
      if (document.visibilityState === 'visible')
        (navigator as unknown as { wakeLock: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
          .request('screen')
          .then((l) => (lock = l))
          .catch(() => {});
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      document.removeEventListener('visibilitychange', take);
      void lock?.release();
    };
  }, [live.room]);

  useEffect(() => {
    const as = params.get('as');
    if (as && s.users.some((u) => u.id === as)) setUser('app', as);
    if (params.get('ready') === '1') setReady(true);
  }, [params, s.users, setUser]);

  useEffect(() => {
    if (sound) return;
    const on = () => {
      unlock();
      setTimeout(() => setSound(soundReady()), 50);
    };
    window.addEventListener('pointerdown', on);
    return () => window.removeEventListener('pointerdown', on);
  }, [sound]);

  const canRaise = user.role === 'supervisor' || user.role === 'qc' || user.role === 'operator';
  const count =
    user.role === 'tester' ? pendingRequests(s).length : user.role === 'fitter' ? fitterJobs(s, user.id).length : myTickets(s, user, now).filter((t) => t.status !== 'fixed').length;

  return (
    <div data-theme={theme} className="dash grid min-h-dvh place-items-center bg-surface text-ink sm:bg-[var(--surface-sunken)] sm:py-6">
      <div className="phone relative flex h-dvh w-full flex-col overflow-hidden bg-surface sm:h-[min(860px,calc(100dvh-48px))] sm:w-[420px] sm:rounded-[40px] sm:border sm:border-line sm:shadow-sheet">
        <div className="flex h-12 shrink-0 items-center justify-between px-4 pt-2 text-[13px] tabular-nums">
          <span className="flex h-9 items-center gap-2 rounded-full bg-raised px-3 font-medium">
            <span
              aria-label={live.room ? (live.state === 'live' ? 'Live' : 'Not connected') : undefined}
              title={live.room ? (live.state === 'live' ? `Live · ${live.room}` : 'Not connected') : undefined}
              className={cx('size-1.5 rounded-full', live.room && live.state !== 'live' ? 'bg-critical' : 'bg-[var(--lime)]')}
            />
            {hhmm(now)}
          </span>
          <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}
            aria-label={lang === 'hi' ? 'Switch to English' : 'हिंदी में देखें'}
            className="h-9 rounded-full bg-raised px-3 text-[13px] font-medium"
          >
            {lang === 'hi' ? 'English' : 'हिंदी'}
          </button>
          <button type="button" onClick={() => setPerson(true)} className="flex h-9 items-center gap-2 rounded-full bg-raised pr-1 pl-3 text-[13px] font-medium" aria-label={`Signed in as ${user.name}. Switch person or theme`}>
            <span className="text-muted">
              {user.shift === 'G' ? 'Day' : `${user.shift} shift`}
              {user.shift !== 'G' && user.shift !== shiftAt(now) ? ' (off)' : ''}
            </span>
            <span className="grid size-7 place-items-center rounded-full bg-[var(--v4,var(--brand))] text-[11px] font-semibold text-white">{user.name.split(' ').map((p) => p[0]).join('')}</span>
          </button>
          </span>
        </div>
        {ready && !sound && (
          <button type="button" onClick={() => unlock()} className="mx-4 mb-1 rounded-full bg-[var(--lime)] px-4 py-2 text-left text-[13px] font-medium text-[var(--on-lime)]">
            {tr('Tap anywhere to turn on alert sound')}
          </button>
        )}
        <main className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <Outlet />
        </main>
        <nav aria-label="App" className={cx('mx-4 mt-2 mb-[max(12px,env(safe-area-inset-bottom))] grid h-14 shrink-0 gap-1 rounded-full bg-raised p-1.5', canRaise ? 'grid-cols-3' : 'grid-cols-2')}>
          <Tab to="/app" end icon={<Notification size={18} />} label={tr('Alerts')} badge={count} />
          {canRaise && <Tab to="/app/raise" icon={<Add size={18} />} label={tr('Raise ticket')} />}
          <Tab to="/app/previous" icon={<RecentlyViewed size={18} />} label={tr('History')} />
        </nav>
        {ready && <TakeoverLayer s={s} user={user} now={now} />}
        {person && <PersonSheet onClose={() => setPerson(false)} />}
        {!ready && (
          <Onboarding
            onDone={() => {
              unlock();
              setSound(true);
              try {
                localStorage.setItem('qc.app.ready', '1');
              } catch {
                /* ignore */
              }
              setReady(true);
            }}
          />
        )}
      </div>
    </div>
  );
}

function Tab({ to, icon, label, badge, end }: { to: string; icon: React.ReactNode; label: string; badge?: number; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cx('relative flex items-center justify-center gap-1.5 rounded-full text-[13px] leading-4 transition-colors', isActive ? 'bg-ink font-medium text-surface' : 'text-muted hover:text-ink')
      }
    >
      <span className="relative">
        {icon}
        {!!badge && (
          <span className="absolute -top-1.5 left-3 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-critical px-1 text-[11px] leading-none font-semibold text-on-critical tabular-nums">
            {badge}
          </span>
        )}
      </span>
      {label}
    </NavLink>
  );
}
