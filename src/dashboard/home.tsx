// Overview for the QC manager and the supervisor, redesigned for the jury feedback:
// one clear answer first ("is anything wrong right now?"), a few visual numbers, and everything else
// on demand in a side panel. Nothing is spread on the page that the person did not ask for.
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Close } from '@carbon/icons-react';
import type { MillState, Ticket, User } from '../engine/types';
import { useMillState, useNow, useUser } from '../store/store';
import { bySeverityThenAge, escalation, waitingOn } from '../engine/selectors';
import { covers, failWord, frameWord, limitFor, withUnit } from '../engine/reducer';
import { shiftResponse, topCauses } from '../engine/analytics';
import { DAY, HOUR, dayMonth, hhmm, mill, millDayKey, millHour, shiftAt, timer } from '../engine/time';
import { cx, SeverityBadge } from '../ui/primitives';
import { Hero, PeriodSwitch, useBoard, WidgetBoard } from './widgets';

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const greeting = (now: number) => {
  const h = millHour(now);
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
const stagger = (i: number) => ({ '--i': i }) as CSSProperties;
/** "just now", "25 min ago", "3 h ago", "2 days ago": one unit, easy to read at a glance. */
export const since = (ms: number) => {
  const m = Math.round(ms / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

// ---------- side panel: details only when someone asks ----------
export function Drawer({ open, title, sub, onClose, children, footer }: { open: boolean; title: string; sub?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="Close" className="anim-fade absolute inset-0 bg-[var(--scrim)]" onClick={onClose} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="anim-slide relative flex h-full w-full max-w-[520px] flex-col bg-surface shadow-sheet outline-none">
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div>
            <h2 className="t-section">{title}</h2>
            {sub && <p className="t-small mt-1 text-muted">{sub}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-10 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink">
            <Close size={20} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="border-t border-line px-6 py-4">{footer}</footer>}
      </div>
    </div>
  );
}

// ---------- page header: one line of context, one greeting ----------
export function Greeting({ now, user, right }: { now: number; user: User; right?: ReactNode }) {
  // One headline, then the context as small separate facts: live time, shift, date.
  const pill = 'flex h-8 items-center gap-2 rounded-full bg-raised px-3.5 text-[13px] text-muted';
  return (
    <header className="anim-in flex flex-wrap items-end justify-between gap-6">
      <div>
        <h1 className="text-[44px] leading-[1.05] font-normal tracking-[-0.03em]">
          {greeting(now)}, <span className="text-muted">{user.name.split(' ')[0]}</span>
        </h1>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className={cx(pill, 'text-ink')}>
            <span className="relative flex size-2">
              <span className="breathe absolute inset-0 rounded-full bg-[var(--lime,var(--ok))]" />
            </span>
            <span className="t-data text-[13px]">{hhmm(now)}</span>
          </span>
          <span className={pill}>{shiftAt(now)} shift</span>
          <span className={pill}>
            {WEEKDAY[new Date(now + 5.5 * HOUR).getUTCDay()]}, {dayMonth(now)}
          </span>
        </div>
      </div>
      {right}
    </header>
  );
}

// ---------- the frames, as one glanceable strip ----------
type FrameMood = 'alert' | 'fixing' | 'retest' | 'calm';
function frameMoods(s: MillState, now: number) {
  const m = new Map<string, { mood: FrameMood; t?: Ticket; month: number }>();
  const since = now - 30 * DAY;
  for (const f of s.frames) m.set(f.id, { mood: 'calm', month: 0 });
  for (const t of s.tickets) {
    if (t.createdAt > now) continue;
    const e = m.get(t.frameId);
    if (!e) continue;
    if (t.createdAt >= since && t.severity !== 'minor') e.month += 1;
    if (t.status === 'closed') continue;
    const mood: FrameMood = t.status === 'fixed' ? 'retest' : t.workingAt ? 'fixing' : 'alert';
    const rank = { alert: 3, fixing: 2, retest: 1, calm: 0 };
    if (rank[mood] > rank[e.mood]) Object.assign(e, { mood, t });
  }
  return m;
}

export function FrameStrip({ s, now, frames, onOpen, big }: { s: MillState; now: number; frames: string[]; onOpen: (t: Ticket | undefined, frameId: string) => void; big?: boolean }) {
  const moods = useMemo(() => frameMoods(s, now), [s, now]);
  const cols = frames.length > 12 ? 12 : frames.length;
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} role="list" aria-label="Frames">
      {frames.map((id, i) => {
        const e = moods.get(id)!;
        const n = Number(id.slice(3));
        return (
          <button
            key={id}
            type="button"
            role="listitem"
            onClick={() => onOpen(e.t, id)}
            title={`${frameWord(id)}${e.month ? ` · ${e.month} alert${e.month > 1 ? 's' : ''} in 30 days` : ''}`}
            aria-label={`${frameWord(id)}: ${e.mood === 'calm' ? 'running' : e.mood}`}
            style={stagger(i)}
            className={cx(
              'anim-pop relative flex flex-col items-center justify-center rounded-[10px] font-semibold tabular-nums transition-transform hover:-translate-y-0.5',
              big ? 'h-16 text-[17px]' : 'h-12 text-[14px]',
              e.mood === 'alert' && 'pulse-critical bg-critical text-on-critical',
              e.mood === 'fixing' && 'bg-major-fill text-ink',
              e.mood === 'retest' && 'bg-brand-soft text-brand-text ring-1 ring-[var(--brand)]',
              e.mood === 'calm' && 'bg-ok-soft text-ok',
            )}
          >
            {n}
            {e.mood === 'calm' && e.month >= 2 && (
              <span className="absolute bottom-1.5 flex gap-0.5" aria-hidden>
                {Array.from({ length: Math.min(4, e.month) }, (_, k) => (
                  <span key={k} className="size-1 rounded-full bg-[var(--ok)] opacity-60" />
                ))}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function StripLegend() {
  const item = (cls: string, word: string) => (
    <span className="flex items-center gap-1.5">
      <span className={cx('size-2.5 rounded-[3px]', cls)} />
      {word}
    </span>
  );
  return (
    <div className="t-small flex flex-wrap gap-x-4 gap-y-1 text-muted">
      {item('bg-ok-soft ring-1 ring-[var(--ok)]', 'Running')}
      {item('bg-critical', 'Alert')}
      {item('bg-major-fill', 'Being fixed')}
      {item('bg-brand-soft ring-1 ring-[var(--brand)]', 'Waiting for re-test')}
      <span className="flex items-center gap-1.5">
        <span className="flex gap-0.5">
          <span className="size-1 rounded-full bg-[var(--ok)]" />
          <span className="size-1 rounded-full bg-[var(--ok)]" />
        </span>
        Repeat alerts this month
      </span>
    </div>
  );
}

// ---------- a live alert as the hero ----------
export function LiveCard({ s, t, now, onOpen, i }: { s: MillState; t: Ticket; now: number; onOpen: () => void; i: number }) {
  const esc = escalation(t, now);
  const reading = t.readings[0];
  const rule = reading ? limitFor(s, t.productId, reading) : undefined;
  const steps: [string, boolean][] = [
    ['Alert', true],
    ['Fixing', !!t.workingAt],
    ['Fixed', !!t.fixedAt],
    ['Closed', t.status === 'closed'],
  ];
  const critical = t.severity === 'critical';
  const late = !t.workingAt && esc.timer === 'over';
  return (
    <button
      type="button"
      onClick={onOpen}
      style={stagger(i)}
      className={cx('anim-in group grid w-full items-center gap-6 rounded-[20px] p-6 text-left transition-transform hover:-translate-y-0.5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]', critical ? 'bg-critical-soft' : 'bg-major-soft')}
    >
      <div className="flex min-w-0 items-center gap-5">
        <span className={cx('grid size-16 shrink-0 place-items-center rounded-[16px] text-[26px] font-bold tabular-nums', critical ? 'pulse-critical bg-critical text-on-critical' : 'bg-major-fill text-ink')}>{Number(t.frameId.slice(3))}</span>
        <div className="min-w-0">
          <SeverityBadge level={t.severity} />
          <p className="t-alert mt-0.5 truncate">{reading ? failWord(rule, reading.test, reading.value) : t.title}</p>
          <p className="t-small text-muted">{reading ? `${withUnit(reading.test, reading.value)} · Lot ${t.lotId}` : `Lot ${t.lotId}`}</p>
        </div>
      </div>
      <ol className="flex gap-1.5" aria-label="Progress">
        {steps.map(([w, done], k) => (
          <li key={w} className="flex flex-1 flex-col gap-1.5">
            <span className={cx('h-2 rounded-full', done ? (critical ? 'bg-critical' : 'bg-major-fill') : 'bg-[var(--grid)]', !done && steps[k - 1]?.[1] && 'opacity-60')} />
            <span className={cx('text-[12px]', done ? 'font-semibold text-ink' : 'text-muted')}>{w}</span>
          </li>
        ))}
      </ol>
      <div className="text-right">
        <p className={cx('t-stat', late ? 'text-critical' : 'text-ink')}>{timer(now - t.alertAt)}</p>
        <p className="t-small text-muted">{t.workingAt ? waitingOn(s, t, now) : `Waiting on ${waitingOn(s, t, now)}`}</p>
      </div>
    </button>
  );
}

/** Two bars: yarn made before a fix now, against the phone-call days. */
export function Compare({ now: n, before }: { now: number; before: number }) {
  const max = Math.max(n, before);
  return (
    <span className="flex w-28 flex-col gap-1.5" role="img" aria-label={`${Math.round(n)} kg now, ${before} kg before`}>
      <span className="flex items-center gap-2">
        <span className="anim-grow-x h-2.5 rounded-full bg-[var(--ok)]" style={{ width: `${(n / max) * 100}%` }} />
      </span>
      <span className="flex items-center gap-2">
        <span className="anim-grow-x h-2.5 rounded-full bg-[var(--grid)]" style={{ width: `${(before / max) * 100}%`, ...stagger(2) }} />
      </span>
    </span>
  );
}

// ---------- "worth a look": at most three, each one sentence ----------
export type Hint = { key: string; big: string; text: string; to: string };
export function hints(s: MillState, now: number, mine: (t: Ticket) => boolean, onlyShift?: string): Hint[] {
  const since = mill(millDayKey(now)) - 29 * DAY;
  const month = s.tickets.filter((t) => t.createdAt >= since && t.createdAt <= now && t.severity !== 'minor' && mine(t));
  const out: Hint[] = [];
  const byFrame = new Map<string, number>();
  for (const t of month) byFrame.set(t.frameId, (byFrame.get(t.frameId) ?? 0) + 1);
  const [rf, rn] = [...byFrame.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (rf && rn >= 3) out.push({ key: 'frame', big: `${rn}×`, text: `${frameWord(rf)} failed ${rn} times this month`, to: `/dashboard/tickets?frame=${rf}&tab=all` });
  const slow = shiftResponse(month).filter((x) => x.mins !== null && x.mins > 5 && (!onlyShift || x.shift === onlyShift)).sort((a, b) => b.mins! - a.mins!)[0];
  if (slow) out.push({ key: 'shift', big: `${Math.round(slow.mins!)} min`, text: `${slow.shift} shift is slow to start fixing`, to: '/dashboard/report' });
  const cause = topCauses(month)[0];
  if (cause && month.length) out.push({ key: 'cause', big: `${cause.value}/${month.length}`, text: `faults were down to ${cause.name.toLowerCase()}`, to: '/dashboard/report' });
  return out.slice(0, 3);
}

// ---------- the page ----------
/** QC manager and supervisor: live alerts pinned on top, then their own board of widgets. */
export function TeamOverview() {
  const s = useMillState();
  const now = useNow();
  const user = useUser('dash');
  const nav = useNavigate();
  const sup = user.role === 'supervisor';
  const mine = (t: Ticket) => !sup || covers(user, t.frameId) || t.seenBy === user.id;
  const frames = s.frames.filter((f) => !sup || !user.frames || (f.num >= user.frames[0] && f.num <= user.frames[1])).map((f) => f.id);
  const live = s.tickets.filter((t) => t.status !== 'closed' && t.status !== 'fixed' && t.severity !== 'minor' && t.createdAt <= now && mine(t)).sort(bySeverityThenAge);
  const board = useBoard(user);
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-8">
      <Greeting now={now} user={user} right={<PeriodSwitch board={board} />} />
      <Hero s={s} now={now} user={user} frames={frames} board={board} />
      {live.length > 0 && (
        <section className="flex flex-col gap-3" aria-label="Live alerts">
          <p className="t-small-strong text-critical">
            {live.length} frame{live.length > 1 ? 's need' : ' needs'} attention
          </p>
          {live.map((t, i) => (
            <LiveCard key={t.id} s={s} t={t} now={now} i={i} onOpen={() => nav(`/dashboard/tickets/${t.id}`)} />
          ))}
        </section>
      )}
      <WidgetBoard s={s} now={now} user={user} frames={frames} board={board} />
    </div>
  );
}
