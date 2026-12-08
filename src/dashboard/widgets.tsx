// The Overview as a board of widgets that each person can arrange.
// Every role starts from a sensible default; "Customise" lets them add widgets from the library,
// remove them, drag or nudge them into place and choose a width. The layout is kept per person
// in this browser (a personal preference, not shared data). Details still open in a side panel.
import { useMemo, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  Add,
  ArrowUpRight,
  EarthFilled,
  ArrowRight,
  Calendar,
  ChartColumn,

  ChartPie,
  Checkmark,
  ChevronLeft,
  ChevronRight,
  Close,
  Draggable,
  Grid,
  Group,
  Idea,
  Repeat,
  Reset,
  Scales,
  Time,
  Tools,
  WarningAlt,
} from '@carbon/icons-react';
import type { MillState, Ticket, User } from '../engine/types';
import { covers, frameWord } from '../engine/reducer';
import { median, messagesFor, type Message } from '../engine/selectors';
import { BASELINE_KG, shiftResponse, topCauses, yarnSaved } from '../engine/analytics';
import { DAY, HOUR, dayMonth, hhmm, mill, millDayKey, timer } from '../engine/time';
import { BarList, ShiftBars } from '../ui/charts';
import { cx } from '../ui/primitives';
import { Compare, Drawer, FrameStrip, hints, StripLegend, type Hint } from './home';
import { MessageList } from './Live';
import { AlertCard, AlertStory } from './plant';

type Size = 1 | 2 | 3;
export type WidgetId = 'frames' | 'start' | 'fix' | 'yarn' | 'hints' | 'activity' | 'calendar' | 'heat' | 'causes' | 'parts' | 'shifts' | 'repeat' | 'week' | 'topAlerts';
type Slot = { id: WidgetId; size: Size };
type Panel = null | 'start' | 'fix' | 'yarn' | 'activity' | { day: number } | { story: string };
const stagger = (i: number) => ({ '--i': i }) as CSSProperties;
const SPAN: Record<Size, string> = { 1: 'md:col-span-1', 2: 'md:col-span-2', 3: 'md:col-span-3' };
const SIZE_WORD: Record<Size, string> = { 1: 'S', 2: 'M', 3: 'L' };

// ---------- the numbers every widget draws from ----------
type Data = ReturnType<typeof useBoardData>;
function useBoardData(s: MillState, now: number, user: User, days = 30) {
  const sup = user.role === 'supervisor';
  const mine = (t: Ticket) => !sup || covers(user, t.frameId) || t.seenBy === user.id;
  return useMemo(() => {
    const today = mill(millDayKey(now));
    const since30 = today - (days - 1) * DAY;
    const all = s.tickets.filter((t) => t.createdAt <= now && mine(t));
    const month = all.filter((t) => t.createdAt >= since30 && t.severity !== 'minor');
    const prevPeriod = all.filter((t) => t.createdAt >= since30 - days * DAY && t.createdAt < since30);
    const prevMain = prevPeriod.filter((t) => t.severity !== 'minor');
    const startOf = (ts: Ticket[]) => median(ts.filter((t) => t.workingAt).map((t) => t.workingAt! - t.alertAt));
    const fixOf = (ts: Ticket[]) => median(ts.filter((t) => t.fixedAt && t.workingAt).map((t) => t.fixedAt! - t.workingAt!));
    const starts = month.filter((t) => t.workingAt).map((t) => t.workingAt! - t.alertAt);
    // Fixing time in 6 steps across this period, and the same for the period before (dashed line).
    // Each point is the typical fix over a rolling window ending there, so a quiet stretch doesn't break the line.
    const steps = (from: number) =>
      Array.from({ length: 8 }, (_, k) => {
        const b = from + ((k + 1) * days * DAY) / 8;
        const a = b - (days * DAY) / 3;
        return median(all.filter((t) => t.severity !== 'minor' && t.fixedAt && t.workingAt && t.createdAt >= a && t.createdAt < b).map((t) => (t.fixedAt! - t.workingAt!) / 60000)) ?? null;
      });
    const weeks = steps(since30);
    // Alerts per frame this period and the one before (the hero barcode).
    const perFrame = new Map<string, number>();
    const perFramePrev = new Map<string, number>();
    for (const t of all) {
      if (t.createdAt >= since30) perFrame.set(t.frameId, (perFrame.get(t.frameId) ?? 0) + 1);
      else if (t.createdAt >= since30 - days * DAY) perFramePrev.set(t.frameId, (perFramePrev.get(t.frameId) ?? 0) + 1);
    }
    // Alerts by weekday and time of day (four-hour blocks), this period.
    const heat = Array.from({ length: 6 }, () => Array(7).fill(0) as number[]);
    for (const t of all) {
      if (t.createdAt < since30) continue;
      const d = new Date(t.createdAt + 5.5 * HOUR);
      heat[Math.floor(d.getUTCHours() / 4)][(d.getUTCDay() + 6) % 7] += 1;
    }
    const parts = new Map<string, number>();
    for (const t of month) if (t.part) parts.set(t.part, (parts.get(t.part) ?? 0) + 1);
    const byFrame = new Map<string, number>();
    for (const t of month) byFrame.set(t.frameId, (byFrame.get(t.frameId) ?? 0) + 1);
    // Every alert per day for the last 35 days (five calendar weeks), and the last 7 by severity.
    const days35 = Array.from({ length: 35 }, (_, i) => {
      const from = today - (34 - i) * DAY;
      return { from, n: all.filter((t) => t.createdAt >= from && t.createdAt < from + DAY).length };
    });
    const days7 = Array.from({ length: 7 }, (_, i) => {
      const from = today - (6 - i) * DAY;
      const ts = all.filter((t) => t.createdAt >= from && t.createdAt < from + DAY);
      return { from, c: ts.filter((t) => t.severity === 'critical').length, m: ts.filter((t) => t.severity === 'major').length, n: ts.filter((t) => t.severity === 'minor').length };
    });
    const week = all.filter((t) => t.createdAt > now - 7 * DAY);
    const SEV = { critical: 0, major: 1, minor: 2 } as const;
    const kgs = month.filter((t) => t.severity === 'critical' && t.affectedKg !== undefined).map((t) => t.affectedKg!);
    const activity = all
      .filter((t) => now - t.createdAt < DAY)
      .flatMap((t) => messagesFor(s, t, now).map((m) => ({ ...m, t })))
      .filter((m) => m.at <= now)
      .sort((a, b) => b.at - a.at);
    return {
      month,
      start: startOf(month),
      startDelta: startOf(month) !== undefined && startOf(prevMain) !== undefined ? startOf(month)! - startOf(prevMain)! : undefined,
      onTime: starts.filter((x) => x <= 5 * 60000).length,
      starts: starts.length,
      fix: fixOf(month),
      fixPrev: fixOf(prevMain),
      fixDelta: fixOf(month) !== undefined && fixOf(prevMain) !== undefined ? fixOf(month)! - fixOf(prevMain)! : undefined,
      weeks,
      perFrame,
      perFramePrev,
      prevPeriod,
      heat,
      since: since30,
      days,
      kg: kgs.length ? kgs.reduce((a, b) => a + b, 0) / kgs.length : yarnSaved(s, now, since30).avgHeld,
      shifts: shiftResponse(month),
      causes: topCauses(month).slice(0, 5),
      parts: [...parts.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 5),
      repeats: [...byFrame.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
      days35,
      days7,
      weekCritical: week.filter((t) => t.severity === 'critical').length,
      weekOpen: week.filter((t) => t.severity !== 'minor' && t.status !== 'closed').length,
      topWeek: week.filter((t) => t.severity !== 'minor').sort((a, b) => SEV[a.severity] - SEV[b.severity] || (b.affectedKg ?? 0) - (a.affectedKg ?? 0) || b.createdAt - a.createdAt),
      activity: activity as (Message & { t?: Ticket })[],
      hints: hints(s, now, mine, sup ? user.shift : undefined),
      lastClosed: all.filter((t) => t.closedAt && t.closedAt <= now).sort((a, b) => b.closedAt! - a.closedAt!)[0]?.closedAt,
      retest: all.filter((t) => t.status === 'fixed').length,
    };
    // recompute once a mill minute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, Math.floor(now / 60000), user.id, days]);
}

// ---------- small pieces ----------
/** Better or worse than the period before (the same comparison the hero and the charts make). */
function Delta({ ms, lowerIsBetter = true }: { ms?: number; lowerIsBetter?: boolean }) {
  if (ms === undefined || Math.abs(ms) < 30_000) return null;
  const better = lowerIsBetter ? ms < 0 : ms > 0;
  const mins = Math.abs(ms) / 60000;
  return (
    <span className={cx('t-small-strong inline-flex items-center gap-1 rounded-full px-2 py-0.5', better ? 'bg-ok-soft text-ok' : 'bg-critical-soft text-critical')} title="Compared with the period before">
      {ms < 0 ? '↓' : '↑'} {mins >= 2 ? `${Math.round(mins)} min` : timer(Math.abs(ms))}
    </span>
  );
}

export const PALETTE = ['var(--v4, var(--brand))', 'var(--lime, var(--ok))', 'var(--v5, var(--data))', 'var(--v3, var(--major-fill))', 'var(--neutral-state)'];
export function Donut({ items, size = 120 }: { items: { name: string; value: number }[]; size?: number }) {
  const total = items.reduce((a, b) => a + b.value, 0) || 1;
  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" role="img" aria-label={items.map((x) => `${x.name} ${x.value}`).join(', ')}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--grid)" strokeWidth={14} />
      {items.map((x, i) => {
        const len = (x.value / total) * c;
        const el = <circle key={x.name} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth={14} strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-acc} className="anim-gauge" style={stagger(i)} />;
        acc += len;
        return el;
      })}
    </svg>
  );
}

/** Smooth line for this period (lime, filled) against the period before (dashed), with the latest values as pills. */
function Curve({ now: a, before: ref }: { now: (number | null)[]; before?: number }) {
  const W = 320;
  const H = 100;
  // Fill gaps inside the line (a stretch with no fixes) from its neighbours; the ends stay where the data stops.
  const fill = (xs: (number | null)[]) =>
    xs.map((v, i) => {
      if (v !== null) return v;
      let l = i - 1;
      while (l >= 0 && xs[l] === null) l--;
      let r = i + 1;
      while (r < xs.length && xs[r] === null) r++;
      if (l < 0 || r >= xs.length) return null;
      return xs[l]! + ((xs[r]! - xs[l]!) * (i - l)) / (r - l);
    });
  const fa = fill(a);
  const vals = [...fa, ref ?? null].filter((x): x is number => x !== null);
  if (vals.length < 2) return <span className="t-small text-muted">Not enough fixes yet.</span>;
  const max = Math.max(...vals) * 1.2;
  const pts = (xs: (number | null)[]) => xs.map((v, i) => (v === null ? null : ([(i / (xs.length - 1)) * W, H - (v / max) * H] as [number, number]))).filter((p): p is [number, number] => !!p);
  const smooth = (p: [number, number][]) =>
    p.reduce((acc, [x, y], i) => {
      if (!i) return `M${x},${y}`;
      const [px, py] = p[i - 1];
      const cx = (px + x) / 2;
      return `${acc} C${cx},${py} ${cx},${y} ${x},${y}`;
    }, '');
  const pa = pts(fa);
  const refY = ref !== undefined ? H - (ref / max) * H : undefined;
  const end = pa.at(-1);
  return (
    <span className="relative block min-h-[104px] flex-1">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 block h-full w-full overflow-visible" role="img" aria-label="Fixing time across this period, against the typical time in the period before">
        <defs>
          <linearGradient id="curve-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--lime)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--lime)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.5, 1].map((f) => (
          <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {refY !== undefined && <line x1="0" x2={W} y1={refY} y2={refY} stroke="var(--neutral-state)" strokeWidth="2" strokeDasharray="4 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
        {pa.length > 1 && <path d={`${smooth(pa)} L${pa.at(-1)![0]},${H} L${pa[0][0]},${H} Z`} fill="url(#curve-fill)" className="anim-fade" />}
        {pa.length > 1 && <path d={smooth(pa)} fill="none" stroke="var(--lime)" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" pathLength={100} strokeDasharray={100} className="anim-draw" />}
      </svg>
      {end && <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--lime)] ring-4 ring-[var(--lime)]/20" style={{ left: `${(end[0] / W) * 100}%`, top: `${(end[1] / H) * 100}%` }} aria-hidden />}
    </span>
  );
}

// ---------- one card grammar for every widget ----------
// header (icon, title, period, open) → one number with its change → one caption → the chart, pinned to the
// bottom in a band of the same height, so charts line up across a row.
export const VALUE = 'text-[34px] leading-none font-medium tracking-[-0.03em] tabular-nums';
export const CAPTION = 'text-[13px] leading-5 text-muted';
const BAND = 'pt-6';

function Card({ icon, title, period, value, delta, caption, children, onOpen, className }: { icon: ReactNode; title: string; period?: string; value?: ReactNode; delta?: ReactNode; caption?: ReactNode; children?: ReactNode; onOpen?: () => void; className?: string }) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-muted">
          {icon}
          <span className="truncate text-[15px] text-ink">{title}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {period && <span className="rounded-full bg-sunken px-2.5 py-1 text-[12px] text-muted">{period}</span>}
          {onOpen && (
            <span className="grid size-8 place-items-center rounded-full bg-sunken text-ink transition-transform group-hover:rotate-45" aria-hidden>
              <ArrowUpRight size={14} />
            </span>
          )}
        </span>
      </span>
      {value !== undefined && (
        <span className="mt-5 block">
          <span className="flex items-baseline gap-3">
            <span className={VALUE}>{value}</span>
            {delta}
          </span>
          {caption && <span className={cx(CAPTION, 'mt-2 block')}>{caption}</span>}
        </span>
      )}
      {children && <span className={cx('flex flex-1 flex-col', value !== undefined ? BAND : 'mt-5')}>{children}</span>}
    </>
  );
  const cls = cx('flex h-full w-full min-w-0 flex-col rounded-[var(--panel-radius)] bg-raised p-6 text-left', className);
  return onOpen ? (
    <button type="button" onClick={onOpen} className={cx(cls, 'group transition-transform hover:-translate-y-0.5')}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Thin horizontal bars, the one bar style used across the board. */
function HBars({ rows, max: maxIn, marker }: { rows: { label: string; value: number; tone?: 'lime' | 'critical' | 'muted'; to?: string; text?: string }[]; max?: number; marker?: { at: number; label: string } }) {
  const max = Math.max(maxIn ?? 0, marker?.at ?? 0, ...rows.map((r) => r.value), 1);
  return (
    <span className="relative flex flex-col gap-3">
      {rows.map((r, i) => {
        const bar = (
          <span className="grid grid-cols-[96px_minmax(0,1fr)_44px] items-center gap-3 text-[13px]">
            <span className="truncate text-muted">{r.label}</span>
            <span className="relative h-2 rounded-full bg-sunken">
              <span
                className="anim-grow-x absolute inset-y-0 left-0 rounded-full"
                style={{ width: `${Math.max(3, (r.value / max) * 100)}%`, background: r.tone === 'lime' ? 'var(--lime)' : r.tone === 'critical' ? 'var(--critical)' : r.tone === 'muted' ? 'var(--neutral-state)' : 'var(--v4)', ...stagger(i) }}
              />
            </span>
            <span className="text-right tabular-nums">{r.text ?? r.value}</span>
          </span>
        );
        return r.to ? (
          <Link key={r.label} to={r.to} className="rounded-[6px] hover:opacity-80">
            {bar}
          </Link>
        ) : (
          <span key={r.label}>{bar}</span>
        );
      })}
      {marker && (
        <span className="pointer-events-none absolute -top-2 -bottom-2 left-[108px] right-[56px]" aria-hidden>
          <span className="absolute inset-y-0 border-l border-dashed border-critical" style={{ left: `${(marker.at / max) * 100}%` }} />
        </span>
      )}
    </span>
  );
}

const DAYS3 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ---------- the library ----------
type Ctx = { s: MillState; now: number; user: User; d: Data; frames: string[]; open: (p: Panel) => void; size: Size; nav: ReturnType<typeof useNavigate> };
type Def = { title: string; desc: string; icon: (p: { size: number }) => ReactNode; sizes: Size[]; render: (c: Ctx) => ReactNode };

const REG: Record<WidgetId, Def> = {
  frames: {
    title: 'Frames',
    desc: 'Every frame at a glance: running, alert, being fixed, waiting for re-test.',
    icon: Grid,
    sizes: [3, 2],
    render: ({ s, now, d, frames, open, nav, user }) => (
      <Card icon={<Grid size={16} />} title="Frames" value={user.role === 'supervisor' ? `${frames.length} running` : `All ${frames.length} running`} caption={d.retest ? `${d.retest} fixed, waiting for the lab re-test` : 'No failed test is waiting for anyone'} onOpen={() => open('activity')}>
        <FrameStrip s={s} now={now} frames={frames} big={false} onOpen={(t, id) => (t ? nav(`/dashboard/tickets/${t.id}`) : nav(`/dashboard/tickets?frame=${id}&tab=all`))} />
        <span className="mt-4 block">
          <StripLegend />
        </span>
      </Card>
    ),
  },
  start: {
    title: 'Time to “I’m fixing”',
    desc: 'How fast someone takes an alert, against the 5 minute target.',
    icon: Time,
    sizes: [1, 2],
    render: ({ d, open }) => {
      const m = d.start !== undefined ? d.start / 60000 : undefined;
      const bad = m !== undefined && m > 5;
      return (
        <Card icon={<Time size={16} />} title="Time to “I’m fixing”" period={PERIOD_WORD[d.days]} value={m !== undefined ? timer(m * 60000) : '–'} delta={<Delta ms={d.startDelta} />} caption={`${d.onTime} of ${d.starts} within the 5 min target`} onOpen={() => open('start')}>
          <span className="relative h-2 rounded-full bg-sunken">
            <span className="anim-grow-x absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, ((m ?? 0) / 10) * 100)}%`, background: bad ? 'var(--critical)' : 'var(--lime)' }} />
            <span className="absolute -top-1.5 -bottom-1.5 left-1/2 border-l border-dashed border-[var(--line-strong)]" />
          </span>
          <span className="mt-2 flex justify-between text-[12px] text-muted">
            <span>0</span>
            <span>5:00 target</span>
            <span>10:00</span>
          </span>
        </Card>
      );
    },
  },
  fix: {
    title: 'Fixing time',
    desc: 'Typical time from “I’m fixing” to fixed, against the period before.',
    icon: Tools,
    sizes: [1, 2],
    render: ({ d, open }) => (
      <Card icon={<Tools size={16} />} title="Fixing time" period={PERIOD_WORD[d.days]} value={d.fix !== undefined ? `${Math.round(d.fix / 60000)} min` : '–'} delta={<Delta ms={d.fixDelta} />} caption="Typical time from “I’m fixing” to fixed" onOpen={() => open('fix')}>
        <Curve now={d.weeks} before={d.fixPrev !== undefined ? d.fixPrev / 60000 : undefined} />
        <span className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-muted">
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-full bg-[var(--lime)]" />This {PERIOD_UNIT[d.days]}<span className="tabular-nums text-ink">{d.fix !== undefined ? `${Math.round(d.fix / 60000)} min` : '–'}</span></span>
          <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-[var(--neutral-state)]" />The {PERIOD_UNIT[d.days]} before<span className="tabular-nums text-ink">{d.fixPrev !== undefined ? `${Math.round(d.fixPrev / 60000)} min` : '–'}</span></span>
        </span>
      </Card>
    ),
  },
  yarn: {
    title: 'Yarn before the fix',
    desc: 'Off-spec yarn per critical alert, against phone-call days.',
    icon: Scales,
    sizes: [1, 2],
    render: ({ d, open }) => (
      <Card
        icon={<Scales size={16} />}
        title="Yarn before the fix"
        period={PERIOD_WORD[d.days]}
        value={d.kg ? `${Math.round(d.kg)} kg` : '–'}
        delta={d.kg ? <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[12px] font-medium text-[var(--lime-text)]">−{Math.round(((BASELINE_KG - d.kg) / BASELINE_KG) * 100)}%</span> : null}
        caption="Off-spec yarn per critical alert"
        onOpen={() => open('yarn')}
      >
        <HBars rows={[{ label: 'With QC Alert', value: Math.round(d.kg ?? 0), tone: 'lime', text: `${Math.round(d.kg ?? 0)}` }, { label: 'Phone calls', value: BASELINE_KG, tone: 'muted' }]} max={BASELINE_KG} />
      </Card>
    ),
  },
  hints: {
    title: 'Worth a look',
    desc: 'Up to three things the data points at: repeat frames, slow shifts, top cause.',
    icon: Idea,
    sizes: [3, 2, 1],
    render: ({ d, size }) => (
      <Card icon={<Idea size={16} />} title="Worth a look" period={PERIOD_WORD[d.days]}>
        {d.hints.length ? (
          <span className={cx('grid gap-3', size === 3 ? 'md:grid-cols-3' : size === 2 ? 'md:grid-cols-2' : '')}>
            {d.hints.map((h: Hint) => (
              <Link key={h.key} to={h.to} className="group flex items-center gap-4 rounded-[18px] bg-sunken px-5 py-4 transition-colors hover:bg-[var(--grid)]">
                <span className="w-16 shrink-0 text-[22px] font-medium tracking-[-0.02em] tabular-nums">{h.big}</span>
                <span className="min-w-0 flex-1 text-[14px]">{h.text}</span>
                <ArrowRight size={16} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
          </span>
        ) : (
          <span className={CAPTION}>Nothing stands out.</span>
        )}
      </Card>
    ),
  },
  activity: {
    title: 'Today’s activity',
    desc: 'The latest messages QC Alert sent and the answers from the floor.',
    icon: Activity,
    sizes: [1, 2, 3],
    render: ({ d, open }) => (
      <Card icon={<Activity size={16} />} title="Today’s activity" period="today" value={d.activity.length} caption={d.activity.length ? 'messages sent and answered' : 'Quiet today'} onOpen={() => open('activity')}>
        {d.activity.length > 0 && (
          <ul className="flex flex-col divide-y divide-[var(--line)]">
            {d.activity.slice(0, 4).map((m, i) => {
              const fixed = /fixed|closed|passed/i.test(m.text);
              const chip = m.dir === 'out' ? { w: 'Sent', c: 'bg-[var(--v4)]' } : fixed ? { w: 'Done', c: 'bg-[var(--lime)]' } : { w: 'Answer', c: 'bg-[var(--v5)]' };
              return (
                <li key={i} className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 py-2.5">
                  <span className="t-data text-[12px] text-muted">{hhmm(m.at)}</span>
                  <span className="min-w-0 truncate text-[13px]">
                    {m.who.split(',')[0]} <span className="text-muted">· {m.t?.frameId}</span>
                  </span>
                  <span className="flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-0.5 text-[12px]">
                    <span className={cx('size-1.5 rounded-full', chip.c)} />
                    {chip.w}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    ),
  },
  calendar: {
    title: 'Alerts calendar',
    desc: 'Five weeks at a glance, each day shaded by how many alerts it had.',
    icon: Calendar,
    sizes: [1, 2],
    render: ({ d, now, open }) => {
      const today = mill(millDayKey(now));
      const lead = (new Date(d.days35[0].from + 5.5 * HOUR).getUTCDay() + 6) % 7;
      const bad = d.days35.filter((x) => x.n >= 3).length;
      const quiet = d.days35.filter((x) => x.n === 0).length;
      const shade = (n: number) => (n === 0 ? 'var(--surface-sunken)' : n === 1 ? 'var(--v2)' : n === 2 ? 'var(--v4)' : 'var(--critical)');
      return (
        <Card icon={<Calendar size={16} />} title="Alerts calendar" period="5 weeks" value={bad} caption={`day${bad === 1 ? '' : 's'} with 3 or more alerts · ${quiet} quiet days`}>
          <span className="grid grid-cols-7 gap-1.5">
            {DAYS3.map((x) => (
              <span key={x} className="text-center text-[11px] text-muted">{x[0]}</span>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <span key={`l${i}`} />
            ))}
            {d.days35.map((x, i) => (
              <button
                key={x.from}
                type="button"
                onClick={() => open({ day: x.from })}
                title={`${dayMonth(x.from)}: ${x.n} alert${x.n === 1 ? '' : 's'}`}
                aria-label={`${dayMonth(x.from)}, ${x.n} alerts`}
                style={{ background: shade(x.n), ...stagger(i) }}
                className={cx('anim-pop h-4 rounded-[5px] transition-transform hover:scale-110', x.from === today && 'ring-2 ring-[var(--ink)] ring-offset-2 ring-offset-[var(--surface-raised)]')}
              />
            ))}
          </span>
          <span className="mt-3 flex items-center gap-3 text-[12px] text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-[var(--v2)]" />1</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-[var(--v4)]" />2</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-critical" />3+</span>
          </span>
        </Card>
      );
    },
  },
  heat: {
    title: 'Alerts by time',
    desc: 'When alerts happen: weekday against time of day, darker means more.',
    icon: EarthFilled,
    sizes: [1, 2],
    render: ({ d }) => {
      const flat = d.heat.flatMap((row, r) => row.map((n, c) => ({ n, r, c })));
      const busiest = flat.reduce((m, x) => (x.n > m.n ? x : m), flat[0]);
      const max = Math.max(1, busiest.n);
      const shade = (n: number) => (n === 0 ? 'var(--v1)' : n / max <= 0.34 ? 'var(--v2)' : n / max <= 0.67 ? 'var(--v3)' : 'var(--v5)');
      return (
        <Card icon={<Time size={16} />} title="Alerts by time" period={PERIOD_WORD[d.days]} value={busiest.n ? `${DAYS3[busiest.c]} ${String(busiest.r * 4).padStart(2, '0')}:00` : '–'} caption={busiest.n ? `busiest time · ${busiest.n} alert${busiest.n === 1 ? '' : 's'}` : 'No alerts'}>
          <span className="grid grid-cols-[34px_repeat(7,minmax(0,1fr))] gap-1.5" role="img" aria-label="Alerts by weekday and time of day">
            <span />
            {DAYS3.map((w) => (
              <span key={w} className="text-center text-[11px] text-muted">{w[0]}</span>
            ))}
            {d.heat.map((row, r) => (
              <span key={r} className="contents">
                <span className="self-center text-[11px] leading-none text-muted">{String(r * 4).padStart(2, '0')}</span>
                {row.map((n, c) => (
                  <span key={c} title={`${DAYS3[c]} ${String(r * 4).padStart(2, '0')}–${String(r * 4 + 4).padStart(2, '0')}: ${n}`} className="anim-pop h-4 rounded-[5px]" style={{ background: shade(n), ...stagger(r * 7 + c) }} />
                ))}
              </span>
            ))}
          </span>
          <span className="mt-3 flex items-center justify-end gap-1.5 text-[12px] text-muted">
            Less
            {['var(--v1)', 'var(--v2)', 'var(--v3)', 'var(--v5)'].map((c) => (
              <span key={c} className="size-2.5 rounded-[3px]" style={{ background: c }} />
            ))}
            More
          </span>
        </Card>
      );
    },
  },
  causes: {
    title: 'Causes',
    desc: 'What the fix reports blamed.',
    icon: ChartPie,
    sizes: [1, 2],
    render: ({ d }) => {
      const total = d.causes.reduce((n, c) => n + c.value, 0);
      const top = d.causes[0];
      return (
        <Card icon={<ChartPie size={16} />} title="Causes" period={PERIOD_WORD[d.days]} value={top ? top.name : '–'} caption={top ? `${top.value} of ${total} fixes · the top cause` : 'No fix reports yet'}>
          {total > 0 && (
            <>
              <span className="flex h-2 gap-1 overflow-hidden rounded-full" role="img" aria-label={d.causes.map((c) => `${c.name} ${c.value}`).join(', ')}>
                {d.causes.map((c, i) => (
                  <span key={c.name} className="anim-grow-x h-full rounded-full" style={{ width: `${(c.value / total) * 100}%`, background: PALETTE[i % PALETTE.length], ...stagger(i) }} />
                ))}
              </span>
              <span className="mt-4 grid grid-cols-2 gap-x-5 gap-y-2">
                {d.causes.map((c, i) => (
                  <span key={c.name} className="flex items-center gap-2 text-[13px]">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                    <span className="truncate text-muted">{c.name}</span>
                    <span className="ml-auto tabular-nums">{c.value}</span>
                  </span>
                ))}
              </span>
            </>
          )}
        </Card>
      );
    },
  },
  parts: {
    title: 'Parts fixed most',
    desc: 'Which part of the machine the fixes touched.',
    icon: Tools,
    sizes: [1, 2],
    render: ({ d }) => (
      <Card icon={<Tools size={16} />} title="Parts fixed most" period={PERIOD_WORD[d.days]} value={d.parts[0]?.name ?? '–'} caption={d.parts[0] ? `${d.parts[0].value} fixes` : 'No fix reports yet'}>
        <HBars rows={d.parts.slice(0, 4).map((p, i) => ({ label: p.name, value: p.value, tone: i === 0 ? 'lime' : undefined }))} />
      </Card>
    ),
  },
  shifts: {
    title: 'By shift',
    desc: 'Time to “I’m fixing” for shifts A, B and C against the 5 minute limit.',
    icon: Group,
    sizes: [1, 2],
    render: ({ d }) => {
      const slow = [...d.shifts].filter((x) => x.mins !== null).sort((a, b) => b.mins! - a.mins!)[0];
      return (
        <Card icon={<Group size={16} />} title="By shift" period={PERIOD_WORD[d.days]} value={slow ? `${slow.shift} shift` : '–'} caption={slow ? `slowest to start fixing · ${slow.mins!.toFixed(1)} min` : 'No alerts'}>
          <HBars rows={d.shifts.map((x) => ({ label: `${x.shift} shift`, value: x.mins ?? 0, tone: (x.mins ?? 0) > 5 ? 'critical' : undefined, text: x.mins === null ? '–' : `${x.mins.toFixed(1)}m` }))} max={10} marker={{ at: 5, label: '5 min' }} />
        </Card>
      );
    },
  },
  repeat: {
    title: 'Frames that repeat',
    desc: 'Frames with the most critical and major alerts.',
    icon: Repeat,
    sizes: [1, 2],
    render: ({ d }) => {
      const [f, n] = d.repeats[0] ?? [];
      return (
        <Card icon={<Repeat size={16} />} title="Frames that repeat" period={PERIOD_WORD[d.days]} value={f ? frameWord(f) : '–'} caption={f ? `${n} alerts · the most of any frame` : 'No repeats'}>
          <HBars rows={d.repeats.slice(0, 4).map(([fr, k], i) => ({ label: frameWord(fr), value: k, tone: i === 0 && k >= 3 ? 'critical' : undefined, to: `/dashboard/tickets?frame=${fr}&tab=all` }))} />
        </Card>
      );
    },
  },
  week: {
    title: 'This week',
    desc: 'Critical alerts in the last 7 days, still open, and a column per day.',
    icon: ChartColumn,
    sizes: [3, 2, 1],
    render: ({ d, now }) => {
      const today = mill(millDayKey(now));
      const peak = Math.max(3, ...d.days7.map((x) => x.c + x.m + x.n));
      return (
        <Card icon={<ChartColumn size={16} />} title="This week" period="last 7 days" value={d.weekCritical} caption={d.weekOpen ? `critical · ${d.weekOpen} still open` : 'critical · all fixed and closed'}>
          <span className="flex h-24 items-end justify-between gap-2" role="img" aria-label="Alerts per day, last 7 days">
            {d.days7.map((x, i) => {
              const n = x.c + x.m + x.n;
              return (
                <span key={x.from} className="flex flex-1 flex-col items-center justify-end gap-2">
                  <span className="anim-grow-y w-2.5 rounded-full" style={{ height: n ? `${Math.max(12, (n / peak) * 72)}px` : '6px', background: x.c ? 'var(--critical)' : x.m ? 'var(--major-fill)' : n ? 'var(--v3)' : 'var(--v1)', ...stagger(i) }} />
                  <span className={cx('text-[11px]', x.from === today ? 'font-medium text-ink' : 'text-muted')}>{x.from === today ? 'Today' : DAYS3[(new Date(x.from + 5.5 * HOUR).getUTCDay() + 6) % 7].slice(0, 2)}</span>
                </span>
              );
            })}
          </span>
        </Card>
      );
    },
  },
  topAlerts: {
    title: 'Top alerts this week',
    desc: 'The most serious alerts as cards; open one to read what happened.',
    icon: WarningAlt,
    sizes: [3, 2],
    render: ({ s, now, d, size, open }) => (
      <div className="flex flex-col gap-3">
        <div className="flex items-end justify-between">
          <h2 className="text-[15px]">Top alerts this week</h2>
          <Link to="/dashboard/tickets?tab=all" className="flex items-center gap-1 text-[13px] text-brand-text hover:underline">
            All past alerts <ArrowRight size={14} />
          </Link>
        </div>
        {d.topWeek.length ? (
          <div className={cx('grid gap-4', size === 3 ? 'md:grid-cols-2 lg:grid-cols-3' : 'md:grid-cols-2')}>
            {d.topWeek.slice(0, size === 3 ? 6 : 4).map((t, i) => (
              <AlertCard key={t.id} s={s} t={t} now={now} i={i} onOpen={() => open({ story: t.id })} />
            ))}
          </div>
        ) : (
          <p className="rounded-[18px] bg-raised px-5 py-4 text-[14px] text-muted">Nothing serious this week.</p>
        )}
      </div>
    ),
  },
};

const DEFAULTS: Record<string, Slot[]> = {
  // What to act on comes first (worth a look), then how the team is doing, then the longer view.
  qc: [
    { id: 'hints', size: 3 },
    { id: 'fix', size: 1 },
    { id: 'heat', size: 1 },
    { id: 'activity', size: 1 },
    { id: 'causes', size: 1 },
    { id: 'yarn', size: 1 },
    { id: 'calendar', size: 1 },
  ],
  supervisor: [
    { id: 'fix', size: 1 },
    { id: 'heat', size: 1 },
    { id: 'activity', size: 1 },
    { id: 'repeat', size: 1 },
    { id: 'calendar', size: 1 },
    { id: 'hints', size: 1 },
  ],
  plant: [
    { id: 'topAlerts', size: 3 },
    { id: 'heat', size: 1 },
    { id: 'yarn', size: 1 },
    { id: 'causes', size: 1 },
  ],
};
export type Period = 7 | 30 | 90;
export const PERIOD_WORD: Record<number, string> = { 7: 'this week', 30: 'this month', 90: 'this quarter' };
const PERIOD_UNIT: Record<number, string> = { 7: 'week', 30: 'month', 90: 'quarter' };
const defaultsFor = (role: string) => DEFAULTS[role] ?? DEFAULTS.qc;
const key = (u: User) => `qc.board.v2.${u.id}`;
const periodKey = (u: User) => `qc.board.period.${u.id}`;
function loadLayout(u: User): Slot[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key(u)) ?? 'null');
    if (Array.isArray(raw)) {
      const ok = raw.filter((x) => x && REG[x.id as WidgetId] && REG[x.id as WidgetId].sizes.includes(x.size)) as Slot[];
      if (ok.length) return ok;
    }
  } catch {
    /* storage blocked or bad data: use the default */
  }
  return defaultsFor(u.role);
}

// ---------- the board ----------
export function useBoard(user: User) {
  const [layout, setLayout] = useState<Slot[]>(() => loadLayout(user));
  const [editing, setEditing] = useState(false);
  const [period, setPeriodState] = useState<Period>(() => {
    try {
      const v = Number(localStorage.getItem(periodKey(user)));
      return v === 7 || v === 90 ? v : 30;
    } catch {
      return 30;
    }
  });
  const setPeriod = (p: Period) => {
    setPeriodState(p);
    try {
      localStorage.setItem(periodKey(user), String(p));
    } catch {
      /* not saved */
    }
  };
  const save = (next: Slot[]) => {
    setLayout(next);
    try {
      localStorage.setItem(key(user), JSON.stringify(next));
    } catch {
      /* not saved; still works for this visit */
    }
  };
  const reset = () => {
    try {
      localStorage.removeItem(key(user));
    } catch {
      /* ignore */
    }
    setLayout(defaultsFor(user.role));
  };
  return { layout, save, reset, editing, setEditing, period, setPeriod };
}

export function CustomiseButton({ editing, onClick }: { editing: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx('t-small-strong flex h-10 items-center gap-2 rounded-full px-4 transition-colors', editing ? 'bg-ink text-surface' : 'border border-line bg-raised hover:bg-sunken')}
    >
      {editing ? <Checkmark size={16} /> : <Grid size={16} />}
      {editing ? 'Done' : 'Customise'}
    </button>
  );
}

export function WidgetBoard({ s, now, user, frames, board }: { s: MillState; now: number; user: User; frames: string[]; board: ReturnType<typeof useBoard> }) {
  const nav = useNavigate();
  const d = useBoardData(s, now, user, board.period);
  const [panel, setPanel] = useState<Panel>(null);
  const [library, setLibrary] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const { layout, save, reset, editing } = board;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= layout.length || from === to) return;
    const next = [...layout];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    save(next);
  };
  const resize = (i: number, size: Size) => save(layout.map((x, k) => (k === i ? { ...x, size } : x)));
  const remove = (i: number) => save(layout.filter((_, k) => k !== i));
  const add = (id: WidgetId) => save([...layout, { id, size: REG[id].sizes.includes(1) ? 1 : REG[id].sizes[0] }]);
  const missing = (Object.keys(REG) as WidgetId[]).filter((id) => !layout.some((x) => x.id === id));
  const dayTickets = panel && typeof panel === 'object' && 'day' in panel ? s.tickets.filter((t) => t.createdAt >= panel.day && t.createdAt < panel.day + DAY && t.createdAt <= now) : [];
  const story = panel && typeof panel === 'object' && 'story' in panel ? s.tickets.find((t) => t.id === panel.story) : undefined;

  return (
    <>
      {editing && (
        <div className="anim-fade sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-ink px-5 py-3 text-surface shadow-sheet">
          <p className="t-small">Drag widgets to move them · choose S, M or L for the width · ✕ removes</p>
          <span className="flex gap-2">
            <button type="button" onClick={reset} className="t-small-strong flex h-9 items-center gap-1.5 rounded-full px-3 opacity-80 hover:opacity-100">
              <Reset size={16} /> Reset
            </button>
            <button type="button" onClick={() => setLibrary(true)} className="t-small-strong flex h-9 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-on-brand">
              <Add size={16} /> Add widget
            </button>
          </span>
        </div>
      )}

      <div className="grid grid-flow-dense gap-4 md:grid-cols-3">
        {layout.map((slot, i) => {
          const def = REG[slot.id];
          return (
            <div
              key={slot.id}
              className={cx('anim-in relative min-w-0', SPAN[slot.size], editing && 'rounded-[24px] outline-2 outline-offset-4 outline-dashed outline-[var(--line-strong)]', drag === i && 'opacity-40')}
              style={stagger(i)}
              draggable={editing}
              onDragStart={(e: DragEvent) => {
                setDrag(i);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => setDrag(null)}
              onDragOver={(e) => editing && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (drag !== null) move(drag, i);
                setDrag(null);
              }}
            >
              <div className={cx('h-full', editing && 'pointer-events-none select-none')}>{def.render({ s, now, user, d, frames, open: setPanel, size: slot.size, nav })}</div>
              {editing && (
                <div className="absolute -top-3 right-3 z-10 flex items-center gap-1 rounded-full border border-line bg-raised p-1 shadow-sheet">
                  <span className="grid size-7 cursor-grab place-items-center text-muted" title="Drag to move" aria-hidden>
                    <Draggable size={16} />
                  </span>
                  <button type="button" aria-label={`Move ${def.title} earlier`} onClick={() => move(i, i - 1)} disabled={i === 0} className="grid size-7 place-items-center rounded-full hover:bg-sunken disabled:opacity-30">
                    <ChevronLeft size={16} />
                  </button>
                  <button type="button" aria-label={`Move ${def.title} later`} onClick={() => move(i, i + 1)} disabled={i === layout.length - 1} className="grid size-7 place-items-center rounded-full hover:bg-sunken disabled:opacity-30">
                    <ChevronRight size={16} />
                  </button>
                  <span className="mx-1 flex rounded-full bg-sunken p-0.5" role="radiogroup" aria-label={`${def.title} width`}>
                    {([1, 2, 3] as Size[]).map((z) => (
                      <button
                        key={z}
                        type="button"
                        role="radio"
                        aria-checked={slot.size === z}
                        disabled={!def.sizes.includes(z)}
                        onClick={() => resize(i, z)}
                        className={cx('t-small-strong h-6 w-7 rounded-full text-[11px] disabled:opacity-25', slot.size === z ? 'bg-ink text-surface' : 'hover:bg-[var(--grid)]')}
                      >
                        {SIZE_WORD[z]}
                      </button>
                    ))}
                  </span>
                  <button type="button" aria-label={`Remove ${def.title}`} onClick={() => remove(i)} className="grid size-7 place-items-center rounded-full text-critical hover:bg-critical-soft">
                    <Close size={16} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {editing && (
          <button type="button" onClick={() => setLibrary(true)} className="flex min-h-[140px] flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-line-strong text-muted hover:bg-raised hover:text-ink md:col-span-1">
            <Add size={24} />
            <span className="t-small-strong">Add widget</span>
          </button>
        )}
      </div>

      {/* widget library */}
      <Drawer open={library} title="Add a widget" sub={missing.length ? `${missing.length} more you can add` : 'Every widget is already on your board'} onClose={() => setLibrary(false)}>
        <ul className="flex flex-col gap-3">
          {missing.map((id) => {
            const def = REG[id];
            const Icon = def.icon;
            return (
              <li key={id} className="flex items-center gap-4 rounded-[16px] border border-line bg-raised p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-sunken">
                  <Icon size={20} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="t-small-strong block">{def.title}</span>
                  <span className="t-small text-muted">{def.desc}</span>
                </span>
                <button type="button" onClick={() => add(id)} className="t-small-strong flex h-9 shrink-0 items-center gap-1 rounded-full bg-[var(--brand)] px-4 text-on-brand">
                  <Add size={16} /> Add
                </button>
              </li>
            );
          })}
        </ul>
      </Drawer>

      {/* details, on demand */}
      <Drawer open={panel === 'start'} title="Time to “I’m fixing”" sub="From the alert to someone taking it, last 30 days" onClose={() => setPanel(null)}
        footer={<Link to="/dashboard/report" className="t-small-strong flex items-center gap-1 text-brand-text">Monthly report <ArrowRight size={14} /></Link>}>
        <p className="t-body mb-6">
          {d.onTime} of {d.starts} alerts were picked up within 5 minutes.
        </p>
        <p className="t-small-strong mb-3 text-muted">By shift</p>
        <div className="pt-6">
          <ShiftBars rows={d.shifts} limit={5} label="Minutes to start fixing, by shift" />
        </div>
      </Drawer>
      <Drawer open={panel === 'fix'} title="Fixing time" sub="What the fix reports say, last 30 days" onClose={() => setPanel(null)}
        footer={<Link to="/dashboard/tickets?tab=closed" className="t-small-strong flex items-center gap-1 text-brand-text">All fixed alerts <ArrowRight size={14} /></Link>}>
        <p className="t-small-strong mb-3 text-muted">Parts fixed most</p>
        {d.parts.length ? <BarList items={d.parts} /> : <p className="t-small text-muted">No fix reports yet.</p>}
        <p className="t-small-strong mt-8 mb-3 text-muted">Causes</p>
        {d.causes.length ? <BarList items={d.causes} /> : <p className="t-small text-muted">No fix reports yet.</p>}
      </Drawer>
      <Drawer open={panel === 'yarn'} title="Yarn made before the fix" sub="Per critical alert, from the fix reports" onClose={() => setPanel(null)}>
        <div className="flex flex-col gap-4">
          <Compare now={d.kg ?? 0} before={BASELINE_KG} />
          <p className="t-body">
            About <b>{Math.round(d.kg ?? 0)} kg</b> per critical alert now, against about <b>{BASELINE_KG} kg</b> when faults were passed on by phone.
          </p>
          <p className="t-small text-muted">The sooner someone starts fixing, the less off-spec yarn the frame makes. The person fixing confirms the amount in the fix report.</p>
        </div>
      </Drawer>
      <Drawer open={panel === 'activity'} title="Today’s messages" sub="What QC Alert sent, and who answered" onClose={() => setPanel(null)}
        footer={<Link to="/dashboard/messages" className="t-small-strong flex items-center gap-1 text-brand-text">All messages <ArrowRight size={14} /></Link>}>
        {d.activity.length ? <MessageList items={d.activity.slice(0, 30)} showFrame /> : <p className="t-small text-muted">No messages today.</p>}
      </Drawer>
      <Drawer open={!!(panel && typeof panel === 'object' && 'day' in panel)} title={panel && typeof panel === 'object' && 'day' in panel ? dayMonth(panel.day) : ''} sub={`${dayTickets.length} alert${dayTickets.length === 1 ? '' : 's'}`} onClose={() => setPanel(null)}>
        {dayTickets.length ? (
          <ul className="flex flex-col divide-y divide-[var(--line)]">
            {dayTickets.map((t) => (
              <li key={t.id}>
                <Link to={`/dashboard/tickets/${t.id}`} className="flex items-center gap-3 py-3 hover:bg-sunken">
                  <span className="t-data w-12 text-[13px] text-muted">{hhmm(t.createdAt)}</span>
                  <span className={cx('size-2.5 rounded-full', t.severity === 'critical' ? 'bg-critical' : t.severity === 'major' ? 'bg-major-fill' : 'bg-[var(--neutral-state)]')} />
                  <span className="t-small-strong flex-1">
                    {frameWord(t.frameId)} · {t.title}
                  </span>
                  <ChevronRight size={16} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="t-small text-muted">No alerts on this day.</p>
        )}
      </Drawer>
      <Drawer open={!!story} title="What happened" onClose={() => setPanel(null)}
        footer={story ? <Link to={`/dashboard/tickets/${story.id}`} className="t-small-strong flex items-center gap-1 text-brand-text">Full alert <ArrowRight size={14} /></Link> : undefined}>
        {story && <AlertStory s={s} t={story} now={now} />}
      </Drawer>
    </>
  );
}



// ---------- the hero: one big number, actions, and alerts per frame as a barcode ----------
export function PeriodSwitch({ board }: { board: ReturnType<typeof useBoard> }) {
  return (
    <span className="flex rounded-full bg-raised p-1" role="radiogroup" aria-label="Period">
      {([7, 30, 90] as Period[]).map((p) => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={board.period === p}
          onClick={() => board.setPeriod(p)}
          className={cx('h-9 rounded-full px-5 text-[14px] transition-colors', board.period === p ? 'bg-sunken font-medium text-ink' : 'text-muted hover:text-ink')}
        >
          {p === 7 ? 'Week' : p === 30 ? 'Month' : 'Quarter'}
        </button>
      ))}
    </span>
  );
}

export function Hero({ s, now, user, frames, board }: { s: MillState; now: number; user: User; frames: string[]; board: ReturnType<typeof useBoard> }) {
  const d = useBoardData(s, now, user, board.period);
  const nav = useNavigate();
  const m = d.start !== undefined ? d.start / 60000 : undefined;
  const mm = m !== undefined ? Math.floor(m) : undefined;
  const ss = m !== undefined ? Math.round((m - Math.floor(m)) * 60) : undefined;
  const bad = m !== undefined && m > 5;
  // Frames in groups, one per supervisor range (frames 1–12, 13–24); a supervisor sees only his own.
  const groups = [frames.filter((f) => Number(f.slice(3)) <= 12), frames.filter((f) => Number(f.slice(3)) > 12)].filter((g) => g.length);
  const counts = frames.map((f) => d.perFrame.get(f) ?? 0);
  const peak = Math.max(3, ...counts);
  const avg = counts.reduce((a, b) => a + b, 0) / Math.max(1, frames.length);
  const liveOn = new Set(s.tickets.filter((t) => t.status !== 'closed' && t.status !== 'fixed' && t.createdAt <= now).map((t) => t.frameId));
  const who = (g: string[]) => s.users.find((u) => u.role === 'supervisor' && u.shift === 'A' && u.frames && covers(u, g[0]))?.name.split(' ')[0] ?? 'Supervisor';
  const sum = (g: string[], map: Map<string, number>) => g.reduce((n, f) => n + (map.get(f) ?? 0), 0);
  const H = 132; // chart band height, px
  const PANEL = 'flex min-w-0 flex-col rounded-[var(--panel-radius)] bg-raised p-6';
  const share = d.starts ? d.onTime / d.starts : 0;
  return (
    <section className="anim-in grid gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,2.2fr)]" aria-label="At a glance">
      {/* block 1: how fast alerts are picked up — the one number this page is about */}
      <div className={PANEL}>
        <p className="flex items-center gap-2 text-[15px]">
          <Time size={16} className="text-muted" />
          Time to “I’m fixing”
        </p>
        <p className="mt-6 flex items-baseline gap-3">
          <span className={cx('text-[72px] leading-none font-medium tracking-[-0.04em] tabular-nums', bad && 'text-critical')}>
            {mm !== undefined ? (
              <>
                {mm}
                <span className="text-muted">:{String(ss).padStart(2, '0')}</span>
              </>
            ) : (
              '–'
            )}
          </span>
          <Delta ms={d.startDelta} />
        </p>
        <p className="mt-2 text-[13px] text-muted">Typical time from alert to someone starting the fix</p>
        <div className="mt-6">
          <div className="h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={`${d.onTime} of ${d.starts} picked up within 5 minutes`}>
            <span className="anim-grow-x block h-full rounded-full bg-[var(--lime)]" style={{ width: `${share * 100}%` }} />
          </div>
          <p className="mt-2 text-[13px] text-muted">
            <span className="font-medium text-ink">{d.onTime} of {d.starts}</span> within the 5 min target
          </p>
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-8">
          <button type="button" onClick={() => nav('/dashboard/tickets')} className="flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-surface">
            Alerts <ArrowUpRight size={16} />
          </button>
          <button type="button" onClick={() => nav(user.role === 'supervisor' ? '/dashboard/messages' : '/dashboard/report')} className="flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-surface">
            {user.role === 'supervisor' ? 'Messages' : 'Report'} <ArrowUpRight size={16} />
          </button>
          <button type="button" aria-label={board.editing ? 'Done customising' : 'Customise the board'} title={board.editing ? 'Done' : 'Customise the board'} onClick={() => board.setEditing(!board.editing)} className={cx('grid size-11 place-items-center rounded-full border transition-colors', board.editing ? 'border-transparent bg-[var(--lime)] text-[var(--on-lime)]' : 'border-line-strong text-ink hover:bg-raised')}>
            {board.editing ? <Checkmark size={18} /> : <Grid size={18} />}
          </button>
        </div>
      </div>

      {/* block 2: where the alerts were, frame by frame */}
      <div className={PANEL}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="flex items-center gap-2 text-[15px]">
            <ChartColumn size={16} className="text-muted" />
            Alerts per frame
            <span className="rounded-full bg-sunken px-2.5 py-1 text-[12px] text-muted">{PERIOD_WORD[d.days]}</span>
          </p>
          <span className="flex items-center gap-4 text-[12px] text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-[var(--v4)]" />Alerts</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-[var(--lime)]" />Most</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-critical" />Open now</span>
            <span className="flex items-center gap-1.5"><span className="w-4 border-t border-dashed border-[var(--line-strong)]" />Average {avg.toFixed(1)}</span>
          </span>
        </div>
        <div className="mt-6 grid min-w-0 flex-1 gap-8 md:grid-cols-2">
          {groups.map((g, gi) => {
            const n = sum(g, d.perFrame);
            const before = sum(g, d.perFramePrev);
            const change = before >= 3 ? Math.round(((n - before) / before) * 100) : undefined;
            const mostN = Math.max(...g.map((f) => d.perFrame.get(f) ?? 0));
            const most = g.filter((f) => (d.perFrame.get(f) ?? 0) === mostN);
            const open = g.filter((f) => liveOn.has(f)).length;
            const name = who(g);
            return (
              <div key={gi} className={cx('flex min-w-0 flex-col', gi > 0 && 'md:border-l md:border-line md:pl-8')}>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sunken text-[12px] font-medium" aria-hidden>{name[0]}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium">{name}</span>
                      <span className="block text-[12px] text-muted">Frames {Number(g[0].slice(3))}–{Number(g.at(-1)!.slice(3))}</span>
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="flex items-baseline justify-end gap-1.5">
                      <span className="text-[34px] leading-none font-medium tracking-[-0.03em] tabular-nums">{n}</span>
                      <span className="text-[13px] text-muted">alerts</span>
                    </span>
                    {change !== undefined && (
                      <span className={cx('mt-1 block text-[12px] font-medium', change === 0 ? 'text-muted' : change < 0 ? 'text-[var(--lime-text)]' : 'text-critical')}>
                        {change === 0 ? 'Same as before' : `${change > 0 ? '↑' : '↓'} ${Math.abs(change)}% vs before`}
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 text-[12px]">
                  {mostN >= 2 && (
                    <button type="button" onClick={() => nav(`/dashboard/tickets?frame=${most[0]}&tab=all`)} className="flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-1 hover:text-ink">
                      <span className="size-2 rounded-full bg-[var(--lime)]" />
                      Most: <span className="font-medium">{most.length === 1 ? frameWord(most[0]) : `Frames ${most.map((f) => Number(f.slice(3))).join(', ')}`}</span> · {mostN}{most.length > 1 ? ' each' : ''}
                    </button>
                  )}
                  <span className={cx('flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-1', open ? 'text-critical' : 'text-muted')}>
                    <span className={cx('size-2 rounded-full', open ? 'bg-critical' : 'bg-[var(--line-strong)]')} />
                    {open ? `${open} open now` : 'Nothing open'}
                  </span>
                </div>
                <div className="relative mt-auto pt-6" style={{ height: H + 24 }}>
                  <span className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[var(--line-strong)]" style={{ bottom: (avg / peak) * (H - 40) + 20 }} aria-hidden />
                  <div className="absolute inset-0 flex items-end justify-between">
                    {g.map((f, i) => {
                      const c = d.perFrame.get(f) ?? 0;
                      const live = liveOn.has(f);
                      const hot = c === mostN && c >= 2;
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() => nav(`/dashboard/tickets?frame=${f}&tab=all`)}
                          title={`${frameWord(f)}: ${c} alert${c === 1 ? '' : 's'} ${PERIOD_WORD[d.days]}${live ? ' · open now' : ''}`}
                          aria-label={`${frameWord(f)}, ${c} alerts`}
                          className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                        >
                          {c > 0 && <span className={cx('text-[11px] leading-3 tabular-nums', hot || live ? 'font-medium text-ink' : 'text-muted')}>{c}</span>}
                          <span
                            className={cx('anim-grow-y w-3 max-w-[60%] rounded-full transition-opacity group-hover:opacity-70', live && 'pulse-critical')}
                            style={{ height: c ? (c / peak) * (H - 40) : 4, background: live ? 'var(--critical)' : hot ? 'var(--lime)' : c ? 'var(--v4)' : 'var(--v1)', ...stagger(i + gi * 12) }}
                          />
                          <span className={cx('text-[10px] leading-3 tabular-nums', hot ? 'font-medium text-ink' : 'text-muted')}>{Number(f.slice(3))}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
