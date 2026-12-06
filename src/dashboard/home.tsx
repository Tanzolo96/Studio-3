// Overview for the QC manager and the supervisor, redesigned for the jury feedback:
// one clear answer first ("is anything wrong right now?"), a few visual numbers, and everything else
// on demand in a side panel. Nothing is spread on the page that the person did not ask for.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Checkmark, ChevronRight, Close } from '@carbon/icons-react';
import type { MillState, Ticket, User } from '../engine/types';
import { useMillState, useNow, useUser } from '../store/store';
import { bySeverityThenAge, escalation, median, messagesFor, waitingOn, type Message } from '../engine/selectors';
import { covers, failWord, frameWord, limitFor, withUnit } from '../engine/reducer';
import { BASELINE_KG, shiftResponse, topCauses, yarnSaved } from '../engine/analytics';
import { DAY, HOUR, dayMonth, hhmm, mill, millDayKey, millHour, shiftAt, timer } from '../engine/time';
import { BarList, CountUp, Ring, ShiftBars, Sparkline } from '../ui/charts';
import { cx, SeverityBadge } from '../ui/primitives';
import { MessageList } from './Live';

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const greeting = (now: number) => {
  const h = millHour(now);
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
const stagger = (i: number) => ({ '--i': i }) as CSSProperties;
/** "just now", "25 min ago", "3 h ago", "2 days ago": one unit, easy to read at a glance. */
const since = (ms: number) => {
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
  return (
    <header className="anim-in flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="t-small text-muted">
          {WEEKDAY[new Date(now + 5.5 * HOUR).getUTCDay()]} {dayMonth(now)} · {shiftAt(now)} shift · {hhmm(now)}
        </p>
        <h1 className="t-page mt-0.5">
          {greeting(now)}, {user.name.split(' ')[0]}
        </h1>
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

function FrameStrip({ s, now, frames, onOpen, big }: { s: MillState; now: number; frames: string[]; onOpen: (t: Ticket | undefined, frameId: string) => void; big?: boolean }) {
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

function StripLegend() {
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
function LiveCard({ s, t, now, onOpen, i }: { s: MillState; t: Ticket; now: number; onOpen: () => void; i: number }) {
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

// ---------- a number with a picture, that opens its detail ----------
function Tile({ label, value, foot, visual, onOpen, tone, i }: { label: string; value: ReactNode; foot: ReactNode; visual: ReactNode; onOpen: () => void; tone?: 'good' | 'bad'; i: number }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      style={stagger(i)}
      className="anim-in group flex min-w-0 flex-col gap-4 rounded-[20px] border border-line bg-raised p-5 text-left transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-sheet"
    >
      <span className="t-small flex items-center justify-between text-muted">
        {label}
        <ChevronRight size={16} className="opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <span className="flex items-end justify-between gap-4">
        <span>
          <span className={cx('t-stat block', tone === 'bad' ? 'text-critical' : 'text-ink')}>{value}</span>
          <span className={cx('t-small block', tone === 'good' ? 'text-ok' : tone === 'bad' ? 'text-critical' : 'text-muted')}>{foot}</span>
        </span>
        <span className="shrink-0">{visual}</span>
      </span>
    </button>
  );
}

/** Two bars: yarn made before a fix now, against the phone-call days. */
function Compare({ now: n, before }: { now: number; before: number }) {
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
type Hint = { key: string; big: string; text: string; to: string };
function hints(s: MillState, now: number, mine: (t: Ticket) => boolean, onlyShift?: string): Hint[] {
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
export function TeamOverview() {
  const s = useMillState();
  const now = useNow();
  const user = useUser('dash');
  const nav = useNavigate();
  const sup = user.role === 'supervisor';
  const mine = (t: Ticket) => !sup || covers(user, t.frameId) || t.seenBy === user.id;
  const frames = s.frames.filter((f) => !sup || !user.frames || (f.num >= user.frames[0] && f.num <= user.frames[1])).map((f) => f.id);
  const live = s.tickets.filter((t) => t.status !== 'closed' && t.status !== 'fixed' && t.severity !== 'minor' && t.createdAt <= now && mine(t)).sort(bySeverityThenAge);
  const retest = s.tickets.filter((t) => t.status === 'fixed' && mine(t));
  const [drawer, setDrawer] = useState<null | 'start' | 'fix' | 'yarn' | 'activity'>(null);

  const d = useMemo(() => {
    const since = mill(millDayKey(now)) - 29 * DAY;
    const month = s.tickets.filter((t) => t.createdAt >= since && t.createdAt <= now && t.severity !== 'minor' && (!sup || covers(user, t.frameId) || t.seenBy === user.id));
    const starts = month.filter((t) => t.workingAt).map((t) => t.workingAt! - t.alertAt);
    const fixes = month.filter((t) => t.fixedAt && t.workingAt).map((t) => t.fixedAt! - t.workingAt!);
    // Fixing time, week by week (oldest first), for the trend line.
    const weeks = [3, 2, 1, 0].map((w) => {
      const xs = month.filter((t) => t.fixedAt && t.workingAt && t.createdAt > now - (w + 1) * 7 * DAY && t.createdAt <= now - w * 7 * DAY).map((t) => (t.fixedAt! - t.workingAt!) / 60000);
      return median(xs) ?? null;
    });
    const parts = new Map<string, number>();
    for (const t of month) if (t.part) parts.set(t.part, (parts.get(t.part) ?? 0) + 1);
    const activity = s.tickets
      .filter((t) => now - t.createdAt < DAY && t.createdAt <= now && (!sup || covers(user, t.frameId) || t.seenBy === user.id))
      .flatMap((t) => messagesFor(s, t, now).map((m) => ({ ...m, t })))
      .filter((m) => m.at <= now)
      .sort((a, b) => b.at - a.at);
    return {
      month,
      start: median(starts),
      onTime: starts.filter((x) => x <= 5 * 60000).length,
      starts: starts.length,
      fix: median(fixes),
      weeks,
      kg: yarnSaved(s, now, since).avgHeld,
      shifts: shiftResponse(month),
      causes: topCauses(month).slice(0, 5),
      parts: [...parts.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 5),
      activity,
      hints: hints(s, now, (t) => !sup || covers(user, t.frameId) || t.seenBy === user.id, sup ? user.shift : undefined),
    };
    // recompute once a mill minute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, Math.floor(now / 60000), user.id]);

  const startMins = d.start !== undefined ? d.start / 60000 : undefined;
  const last = d.activity[0] as (Message & { t?: Ticket }) | undefined;
  const openFrame = (t: Ticket | undefined, id: string) => (t ? nav(`/dashboard/tickets/${t.id}`) : nav(`/dashboard/tickets?frame=${id}&tab=all`));

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-8">
      <Greeting now={now} user={user} />

      {/* 1 · the answer first */}
      {live.length ? (
        <section className="flex flex-col gap-3" aria-label="Live alerts">
          <p className="t-small-strong text-critical">
            {live.length} frame{live.length > 1 ? 's need' : ' needs'} attention
          </p>
          {live.map((t, i) => (
            <LiveCard key={t.id} s={s} t={t} now={now} i={i} onOpen={() => nav(`/dashboard/tickets/${t.id}`)} />
          ))}
          <div className="mt-2 flex flex-col gap-3 rounded-[20px] border border-line bg-raised p-5">
            <FrameStrip s={s} now={now} frames={frames} onOpen={openFrame} />
            <StripLegend />
          </div>
        </section>
      ) : (
        <section className="anim-in flex flex-col gap-6 rounded-[24px] border border-line bg-raised p-7" aria-label="All frames">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="grid size-12 place-items-center rounded-full bg-ok-soft text-ok">
                <Checkmark size={26} />
              </span>
              <div>
                <p className="t-alert">{sup ? `Your ${frames.length} frames are running` : `All ${frames.length} frames running`}</p>
                <p className="t-small text-muted">{retest.length ? `${retest.length} fixed, waiting for the lab re-test` : 'No failed test is waiting for anyone'}</p>
              </div>
            </div>
            {last && (
              <button type="button" onClick={() => setDrawer('activity')} className="t-small flex items-center gap-2 rounded-full bg-sunken px-4 py-2 text-muted hover:text-ink">
                Last alert closed {since(now - (s.tickets.filter((t) => t.closedAt && t.closedAt <= now && mine(t)).sort((a, b) => b.closedAt! - a.closedAt!)[0]?.closedAt ?? now))}
                <ChevronRight size={14} />
              </button>
            )}
          </div>
          <FrameStrip s={s} now={now} frames={frames} onOpen={openFrame} big={frames.length <= 12} />
          <StripLegend />
        </section>
      )}

      {/* 2 · three numbers, each a picture; tap for the detail */}
      <section className="grid gap-4 md:grid-cols-3" aria-label="This month">
        <Tile
          i={1}
          label="Time to “I’m fixing”"
          value={startMins !== undefined ? <CountUp value={startMins * 60} format={(v) => timer(v * 1000)} /> : '–'}
          foot={startMins === undefined ? 'No alerts yet' : startMins <= 5 ? `On target · ${d.onTime} of ${d.starts} in time` : `Over the 5 min target`}
          tone={startMins === undefined ? undefined : startMins <= 5 ? 'good' : 'bad'}
          visual={
            <Ring value={Math.min(startMins ?? 0, 10)} max={10} size={60} color={startMins !== undefined && startMins > 5 ? 'var(--critical)' : 'var(--ok)'} label="Against the 5 minute target">
              <span className="t-data text-[11px] text-muted">5:00</span>
            </Ring>
          }
          onOpen={() => setDrawer('start')}
        />
        <Tile
          i={2}
          label="Fixing time"
          value={d.fix !== undefined ? <CountUp value={d.fix / 60000} format={(v) => `${Math.round(v)} min`} /> : '–'}
          foot="Typical, last 4 weeks"
          visual={
            <span className="block w-28">
              <Sparkline values={d.weeks} height={44} label="Fixing time week by week" />
            </span>
          }
          onOpen={() => setDrawer('fix')}
        />
        <Tile
          i={3}
          label="Yarn made before the fix"
          value={d.kg ? <CountUp value={d.kg} format={(v) => `${Math.round(v)} kg`} /> : '–'}
          foot={d.kg ? `${Math.round(((BASELINE_KG - d.kg) / BASELINE_KG) * 100)}% less than phone-call days` : 'No fixes yet'}
          tone={d.kg ? 'good' : undefined}
          visual={d.kg ? <Compare now={d.kg} before={BASELINE_KG} /> : null}
          onOpen={() => setDrawer('yarn')}
        />
      </section>

      {/* 3 · worth a look, if anything */}
      {d.hints.length > 0 && (
        <section className="flex flex-col gap-3" aria-label="Worth a look">
          <h2 className="t-small-strong text-muted">Worth a look</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {d.hints.map((h, i) => (
              <Link key={h.key} to={h.to} style={stagger(4 + i)} className="anim-in group flex items-center gap-4 rounded-[16px] bg-sunken px-5 py-4 transition-colors hover:bg-[var(--grid)]">
                <span className="t-section shrink-0 tabular-nums">{h.big}</span>
                <span className="t-small min-w-0 flex-1 text-ink">{h.text}</span>
                <ArrowRight size={16} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 4 · activity, one line; the log opens on demand */}
      {last && (
        <button type="button" onClick={() => setDrawer('activity')} className="group flex items-center gap-4 rounded-[16px] border border-line px-5 py-3.5 text-left hover:bg-raised">
          <span className="relative flex size-2.5 shrink-0">
            <span className="breathe absolute inset-0 rounded-full bg-[var(--brand)]" />
          </span>
          <span className="t-small min-w-0 flex-1 truncate">
            <span className="t-data text-muted">{hhmm(last.at)}</span> <span className="font-semibold">{last.dir === 'out' ? `To ${last.who}` : last.who}</span> · {last.text}
          </span>
          <span className="t-small-strong flex shrink-0 items-center gap-1 text-brand-text">
            {d.activity.length} message{d.activity.length === 1 ? '' : 's'} today <ChevronRight size={14} />
          </span>
        </button>
      )}

      {/* details, on demand */}
      <Drawer open={drawer === 'start'} title="Time to “I’m fixing”" sub="From the alert to someone taking it, last 30 days" onClose={() => setDrawer(null)}
        footer={<Link to="/dashboard/report" className="t-small-strong flex items-center gap-1 text-brand-text">Monthly report <ArrowRight size={14} /></Link>}>
        <p className="t-body mb-6">
          {d.onTime} of {d.starts} alerts were picked up within 5 minutes.
        </p>
        <p className="t-small-strong mb-3 text-muted">By shift</p>
        <div className="pt-6">
          <ShiftBars rows={d.shifts} limit={5} label="Minutes to start fixing, by shift" />
        </div>
      </Drawer>
      <Drawer open={drawer === 'fix'} title="Fixing time" sub="What the fix reports say, last 30 days" onClose={() => setDrawer(null)}
        footer={<Link to="/dashboard/tickets?tab=closed" className="t-small-strong flex items-center gap-1 text-brand-text">All fixed alerts <ArrowRight size={14} /></Link>}>
        <p className="t-small-strong mb-3 text-muted">Parts fixed most</p>
        {d.parts.length ? <BarList items={d.parts} /> : <p className="t-small text-muted">No fix reports yet.</p>}
        <p className="t-small-strong mt-8 mb-3 text-muted">Causes</p>
        {d.causes.length ? <BarList items={d.causes} /> : <p className="t-small text-muted">No fix reports yet.</p>}
      </Drawer>
      <Drawer open={drawer === 'yarn'} title="Yarn made before the fix" sub="Per critical alert, from the fix reports" onClose={() => setDrawer(null)}>
        <div className="flex flex-col gap-4">
          {[
            ['With QC Alert', d.kg ?? 0, 'var(--ok)'],
            ['Phone-call days', BASELINE_KG, 'var(--neutral-state)'],
          ].map(([w, v, c]) => (
            <div key={w as string}>
              <div className="flex justify-between">
                <span className="t-small-strong">{w}</span>
                <span className="t-data">{Math.round(v as number)} kg</span>
              </div>
              <div className="mt-2 h-3 rounded-full bg-sunken">
                <div className="anim-grow-x h-3 rounded-full" style={{ width: `${((v as number) / BASELINE_KG) * 100}%`, background: c as string }} />
              </div>
            </div>
          ))}
          <p className="t-small mt-2 text-muted">The sooner someone starts fixing, the less off-spec yarn the frame makes. The person fixing confirms the amount in the fix report.</p>
        </div>
      </Drawer>
      <Drawer open={drawer === 'activity'} title="Today’s messages" sub="What QC Alert sent, and who answered" onClose={() => setDrawer(null)}
        footer={<Link to="/dashboard/messages" className="t-small-strong flex items-center gap-1 text-brand-text">All messages <ArrowRight size={14} /></Link>}>
        {d.activity.length ? <MessageList items={d.activity.slice(0, 30)} showFrame /> : <p className="t-small text-muted">No messages today.</p>}
      </Drawer>
    </div>
  );
}
