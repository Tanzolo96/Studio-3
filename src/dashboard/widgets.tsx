// The Overview as a board of widgets that each person can arrange.
// Every role starts from a sensible default; "Customise" lets them add widgets from the library,
// remove them, drag or nudge them into place and choose a width. The layout is kept per person
// in this browser (a personal preference, not shared data). Details still open in a side panel.
import { useMemo, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  Add,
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
import { BarList, CountUp, Ring, ShiftBars, Sparkline } from '../ui/charts';
import { cx } from '../ui/primitives';
import { Compare, Drawer, FrameStrip, hints, since, StripLegend, type Hint } from './home';
import { MessageList } from './Live';
import { AlertCard, AlertStory } from './plant';

type Size = 1 | 2 | 3;
export type WidgetId = 'frames' | 'start' | 'fix' | 'yarn' | 'hints' | 'activity' | 'calendar' | 'causes' | 'parts' | 'shifts' | 'repeat' | 'week' | 'topAlerts';
type Slot = { id: WidgetId; size: Size };
type Panel = null | 'start' | 'fix' | 'yarn' | 'activity' | { day: number } | { story: string };
const stagger = (i: number) => ({ '--i': i }) as CSSProperties;
const SPAN: Record<Size, string> = { 1: 'md:col-span-1', 2: 'md:col-span-2', 3: 'md:col-span-3' };
const SIZE_WORD: Record<Size, string> = { 1: 'S', 2: 'M', 3: 'L' };

// ---------- the numbers every widget draws from ----------
type Data = ReturnType<typeof useBoardData>;
function useBoardData(s: MillState, now: number, user: User) {
  const sup = user.role === 'supervisor';
  const mine = (t: Ticket) => !sup || covers(user, t.frameId) || t.seenBy === user.id;
  return useMemo(() => {
    const today = mill(millDayKey(now));
    const since30 = today - 29 * DAY;
    const all = s.tickets.filter((t) => t.createdAt <= now && mine(t));
    const month = all.filter((t) => t.createdAt >= since30 && t.severity !== 'minor');
    const half = (from: number, to: number) => all.filter((t) => t.severity !== 'minor' && t.createdAt >= from && t.createdAt < to);
    const recent = half(now - 15 * DAY, now + 1);
    const before = half(now - 30 * DAY, now - 15 * DAY);
    const startOf = (ts: Ticket[]) => median(ts.filter((t) => t.workingAt).map((t) => t.workingAt! - t.alertAt));
    const fixOf = (ts: Ticket[]) => median(ts.filter((t) => t.fixedAt && t.workingAt).map((t) => t.fixedAt! - t.workingAt!));
    const starts = month.filter((t) => t.workingAt).map((t) => t.workingAt! - t.alertAt);
    const weeks = [3, 2, 1, 0].map((w) => {
      const xs = month.filter((t) => t.fixedAt && t.workingAt && t.createdAt > now - (w + 1) * 7 * DAY && t.createdAt <= now - w * 7 * DAY).map((t) => (t.fixedAt! - t.workingAt!) / 60000);
      return median(xs) ?? null;
    });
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
      startDelta: startOf(recent) !== undefined && startOf(before) !== undefined ? startOf(recent)! - startOf(before)! : undefined,
      onTime: starts.filter((x) => x <= 5 * 60000).length,
      starts: starts.length,
      fix: fixOf(month),
      fixDelta: fixOf(recent) !== undefined && fixOf(before) !== undefined ? fixOf(recent)! - fixOf(before)! : undefined,
      weeks,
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
  }, [s, Math.floor(now / 60000), user.id]);
}

// ---------- small pieces ----------
/** Better or worse than the two weeks before. */
function Delta({ ms, lowerIsBetter = true }: { ms?: number; lowerIsBetter?: boolean }) {
  if (ms === undefined || Math.abs(ms) < 30_000) return null;
  const better = lowerIsBetter ? ms < 0 : ms > 0;
  const mins = Math.abs(ms) / 60000;
  return (
    <span className={cx('t-small-strong inline-flex items-center gap-1 rounded-full px-2 py-0.5', better ? 'bg-ok-soft text-ok' : 'bg-critical-soft text-critical')} title="Compared with the two weeks before">
      {ms < 0 ? '↓' : '↑'} {mins >= 2 ? `${Math.round(mins)} min` : timer(Math.abs(ms))}
    </span>
  );
}

export const PALETTE = ['var(--brand)', 'var(--data)', 'var(--major-fill)', 'var(--ok)', 'var(--neutral-state)'];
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

function Card({ icon, tint, title, aside, children, onOpen, className }: { icon: ReactNode; tint: string; title: string; aside?: ReactNode; children: ReactNode; onOpen?: () => void; className?: string }) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2.5">
          <span className={cx('grid size-8 place-items-center rounded-[10px]', tint)}>{icon}</span>
          <span className="t-small-strong">{title}</span>
        </span>
        {aside}
      </span>
      <span className="flex min-h-0 flex-1 flex-col">{children}</span>
    </>
  );
  const cls = cx('flex h-full w-full min-w-0 flex-col gap-4 rounded-[20px] border border-line bg-raised p-5 text-left', className);
  return onOpen ? (
    <button type="button" onClick={onOpen} className={cx(cls, 'group transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-sheet')}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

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
      <div className="flex h-full flex-col gap-5 rounded-[24px] border border-line bg-raised p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="grid size-12 place-items-center rounded-full bg-ok-soft text-ok">
              <Checkmark size={26} />
            </span>
            <div>
              <p className="t-alert">{user.role === 'supervisor' ? `Your ${frames.length} frames are running` : `All ${frames.length} frames running`}</p>
              <p className="t-small text-muted">{d.retest ? `${d.retest} fixed, waiting for the lab re-test` : 'No failed test is waiting for anyone'}</p>
            </div>
          </div>
          {d.lastClosed && (
            <button type="button" onClick={() => open('activity')} className="t-small flex items-center gap-2 rounded-full bg-sunken px-4 py-2 text-muted hover:text-ink">
              Last alert closed {since(now - d.lastClosed)} <ChevronRight size={14} />
            </button>
          )}
        </div>
        <FrameStrip s={s} now={now} frames={frames} big={frames.length <= 12} onOpen={(t, id) => (t ? nav(`/dashboard/tickets/${t.id}`) : nav(`/dashboard/tickets?frame=${id}&tab=all`))} />
        <StripLegend />
      </div>
    ),
  },
  start: {
    title: 'Time to “I’m fixing”',
    desc: 'How fast someone takes an alert, against the 5 minute target.',
    icon: Time,
    sizes: [1, 2],
    render: ({ d, open, size }) => {
      const m = d.start !== undefined ? d.start / 60000 : undefined;
      const bad = m !== undefined && m > 5;
      return (
        <Card icon={<Time size={16} />} tint="bg-ok-soft text-ok" title="Time to “I’m fixing”" aside={<Delta ms={d.startDelta} />} onOpen={() => open('start')}>
          <span className="flex flex-1 items-center justify-between gap-4">
            <span>
              <span className={cx('t-stat block', bad ? 'text-critical' : 'text-ink')}>{m !== undefined ? <CountUp value={m * 60} format={(v) => timer(v * 1000)} /> : '–'}</span>
              <span className={cx('t-small block', bad ? 'text-critical' : 'text-ok')}>{m === undefined ? 'No alerts yet' : `${d.onTime} of ${d.starts} within 5 min`}</span>
            </span>
            <Ring value={Math.min(m ?? 0, 5)} max={5} size={size > 1 ? 96 : 80} color={bad ? 'var(--critical)' : 'var(--ok)'} label="Share of the 5 minute target used">
              <span className="text-center leading-tight">
                <span className="t-data block text-[12px]">{m !== undefined ? `${Math.round(Math.min(m, 5) / 5 * 100)}%` : '–'}</span>
                <span className="block text-[10px] text-muted">of 5:00</span>
              </span>
            </Ring>
          </span>
        </Card>
      );
    },
  },
  fix: {
    title: 'Fixing time',
    desc: 'Typical time from “I’m fixing” to fixed, with a 4-week trend.',
    icon: Tools,
    sizes: [1, 2],
    render: ({ d, open, size }) => (
      <Card icon={<Tools size={16} />} tint="bg-major-soft text-major" title="Fixing time" aside={<Delta ms={d.fixDelta} />} onOpen={() => open('fix')}>
        <span className="t-stat">{d.fix !== undefined ? <CountUp value={d.fix / 60000} format={(v) => `${Math.round(v)} min`} /> : '–'}</span>
        <span className="mt-2 block">
          <Sparkline values={d.weeks} height={size > 1 ? 70 : 48} color="var(--major-fill)" label="Fixing time, week by week" />
        </span>
        <span className="t-small mt-1 flex justify-between text-muted">
          <span>4 weeks ago</span>
          <span>this week</span>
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
        tint="bg-brand-soft text-brand-text"
        title="Yarn before the fix"
        aside={d.kg ? <span className="t-small-strong rounded-full bg-ok-soft px-2 py-0.5 text-ok">−{Math.round(((BASELINE_KG - d.kg) / BASELINE_KG) * 100)}%</span> : null}
        onOpen={() => open('yarn')}
      >
        <span className="t-stat">{d.kg ? <CountUp value={d.kg} format={(v) => `${Math.round(v)} kg`} /> : '–'}</span>
        <span className="mt-3 flex flex-col gap-2">
          <span className="t-small flex items-center gap-3">
            <span className="w-24 shrink-0 whitespace-nowrap text-muted">QC Alert</span>
            <span className="h-2.5 flex-1 rounded-full bg-sunken">
              <span className="anim-grow-x block h-full rounded-full bg-[var(--ok)]" style={{ width: `${((d.kg ?? 0) / BASELINE_KG) * 100}%` }} />
            </span>
          </span>
          <span className="t-small flex items-center gap-3">
            <span className="w-24 shrink-0 whitespace-nowrap text-muted">Phone calls</span>
            <span className="h-2.5 flex-1 rounded-full bg-[var(--neutral-state)] opacity-40" />
          </span>
        </span>
      </Card>
    ),
  },
  hints: {
    title: 'Worth a look',
    desc: 'Up to three things the data points at: repeat frames, slow shifts, top cause.',
    icon: Idea,
    sizes: [3, 2, 1],
    render: ({ d, size }) => (
      <Card icon={<Idea size={16} />} tint="bg-ai-soft text-ai" title="Worth a look">
        {d.hints.length ? (
          <span className={cx('grid gap-3', size === 3 ? 'md:grid-cols-3' : size === 2 ? 'md:grid-cols-2' : '')}>
            {d.hints.map((h: Hint) => (
              <Link key={h.key} to={h.to} className="group flex items-center gap-4 rounded-[14px] bg-sunken px-4 py-3 transition-colors hover:bg-[var(--grid)]">
                <span className="t-section shrink-0 tabular-nums">{h.big}</span>
                <span className="t-small min-w-0 flex-1">{h.text}</span>
                <ArrowRight size={16} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
          </span>
        ) : (
          <span className="t-small text-muted">Nothing stands out this month.</span>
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
      <Card
        icon={<Activity size={16} />}
        tint="bg-brand-soft text-brand-text"
        title="Today’s activity"
        aside={
          <button type="button" onClick={() => open('activity')} className="t-small-strong flex items-center gap-1 text-brand-text hover:underline">
            {d.activity.length} today <ChevronRight size={14} />
          </button>
        }
      >
        {d.activity.length ? (
          <ol className="relative flex flex-col gap-3 pl-5">
            <span className="absolute top-1.5 bottom-1.5 left-[4px] w-px bg-[var(--grid)]" aria-hidden />
            {d.activity.slice(0, 4).map((m, i) => (
              <li key={i} className="anim-in relative" style={stagger(i)}>
                <span className={cx('absolute -left-5 top-1.5 size-[9px] rounded-full ring-4 ring-[var(--surface-raised)]', m.dir === 'out' ? 'bg-[var(--brand)]' : 'bg-[var(--ok)]')} aria-hidden />
                <span className="t-small block truncate">
                  <span className="t-data text-muted">{hhmm(m.at)}</span> <span className="font-semibold">{m.dir === 'out' ? `To ${m.who.split(',')[0]}` : m.who.split(',')[0]}</span>
                </span>
                <span className="t-small block truncate text-muted">{m.text}</span>
              </li>
            ))}
          </ol>
        ) : (
          <span className="t-small text-muted">Quiet today.</span>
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
      const shade = (n: number) => (n === 0 ? 'bg-sunken text-muted' : n === 1 ? 'bg-ok-soft text-ok' : n === 2 ? 'bg-major-soft text-major' : 'bg-critical text-on-critical');
      return (
        <Card icon={<Calendar size={16} />} tint="bg-sunken text-ink" title="Alerts calendar" aside={<span className="t-small text-muted">last 5 weeks</span>}>
          <span className="grid grid-cols-7 gap-1 text-center">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => (
              <span key={i} className="t-small text-[11px] text-muted">
                {x}
              </span>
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
                style={stagger(i)}
                className={cx('anim-pop grid h-7 place-items-center rounded-[7px] text-[11px] font-semibold tabular-nums transition-transform hover:scale-110', shade(x.n), x.from === today && 'ring-2 ring-[var(--ink)]')}
              >
                {new Date(x.from + 5.5 * HOUR).getUTCDate()}
              </button>
            ))}
          </span>
          <span className="t-small mt-3 flex gap-3 text-muted">
            <span className="flex items-center gap-1"><span className="size-2 rounded-[2px] bg-ok-soft ring-1 ring-[var(--ok)]" />1</span>
            <span className="flex items-center gap-1"><span className="size-2 rounded-[2px] bg-major-soft ring-1 ring-[var(--major-fill)]" />2</span>
            <span className="flex items-center gap-1"><span className="size-2 rounded-[2px] bg-critical" />3+</span>
          </span>
        </Card>
      );
    },
  },
  causes: {
    title: 'Causes',
    desc: 'What the fix reports blamed this month, as a donut.',
    icon: ChartPie,
    sizes: [1, 2],
    render: ({ d, size }) => (
      <Card icon={<ChartPie size={16} />} tint="bg-data-soft text-ink" title="Causes" aside={<span className="t-small text-muted">30 days</span>}>
        {d.causes.length ? (
          <span className="flex flex-1 items-center gap-5 py-1">
            <span className="relative">
              <Donut items={d.causes} size={size > 1 ? 140 : 112} />
              <span className="absolute inset-0 grid place-items-center text-center">
                <span>
                  <span className="t-section block tabular-nums">{d.month.length}</span>
                  <span className="t-small text-muted">faults</span>
                </span>
              </span>
            </span>
            <span className="flex min-w-0 flex-col gap-1.5">
              {d.causes.map((x, i) => (
                <span key={x.name} className="t-small flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: PALETTE[i % PALETTE.length] }} />
                  <span className="truncate">{x.name}</span>
                  <span className="ml-auto pl-2 tabular-nums text-muted">{x.value}</span>
                </span>
              ))}
            </span>
          </span>
        ) : (
          <span className="t-small text-muted">No fix reports yet.</span>
        )}
      </Card>
    ),
  },
  parts: {
    title: 'Parts fixed most',
    desc: 'Which part of the machine the fixes touched.',
    icon: Tools,
    sizes: [1, 2],
    render: ({ d }) => (
      <Card icon={<Tools size={16} />} tint="bg-sunken text-ink" title="Parts fixed most">
        {d.parts.length ? <BarList items={d.parts} /> : <span className="t-small text-muted">No fix reports yet.</span>}
      </Card>
    ),
  },
  shifts: {
    title: 'By shift',
    desc: 'Time to “I’m fixing” for shifts A, B and C against the 5 minute limit.',
    icon: Group,
    sizes: [1, 2],
    render: ({ d }) => (
      <Card icon={<Group size={16} />} tint="bg-sunken text-ink" title="By shift" aside={<span className="t-small text-muted">to “I’m fixing”</span>}>
        <span className="block pt-6">
          <ShiftBars rows={d.shifts} limit={5} label="Minutes to start fixing, by shift" />
        </span>
      </Card>
    ),
  },
  repeat: {
    title: 'Frames that repeat',
    desc: 'Frames with the most critical and major alerts this month.',
    icon: Repeat,
    sizes: [1, 2],
    render: ({ d }) => {
      const max = Math.max(1, ...d.repeats.map(([, n]) => n));
      return (
        <Card icon={<Repeat size={16} />} tint="bg-critical-soft text-critical" title="Frames that repeat" aside={<span className="t-small text-muted">30 days</span>}>
          <span className="flex flex-col gap-2.5">
            {d.repeats.map(([f, n], i) => (
              <Link key={f} to={`/dashboard/tickets?frame=${f}&tab=all`} className="t-small group flex items-center gap-3">
                <span className={cx('grid size-8 shrink-0 place-items-center rounded-[9px] font-semibold tabular-nums', n >= 3 ? 'bg-critical-soft text-critical' : 'bg-sunken')}>{Number(f.slice(3))}</span>
                <span className="h-2 flex-1 rounded-full bg-sunken">
                  <span className="anim-grow-x block h-full rounded-full" style={{ width: `${(n / max) * 100}%`, background: n >= 3 ? 'var(--critical)' : 'var(--data)', ...stagger(i) }} />
                </span>
                <span className="w-14 text-right tabular-nums text-muted group-hover:text-ink">{n} alert{n === 1 ? '' : 's'}</span>
              </Link>
            ))}
          </span>
        </Card>
      );
    },
  },
  week: {
    title: 'This week',
    desc: 'Critical alerts in the last 7 days, still open, and a column per day.',
    icon: ChartColumn,
    sizes: [3, 2, 1],
    render: ({ d, now, size }) => {
      const today = mill(millDayKey(now));
      const peak = Math.max(3, ...d.days7.map((x) => x.c + x.m + x.n));
      return (
        <Card icon={<ChartColumn size={16} />} tint="bg-critical-soft text-critical" title="This week" aside={<span className="t-small text-muted">last 7 days</span>}>
          <span className={cx('flex flex-col gap-4', size === 3 && 'md:flex-row md:items-end md:gap-10')}>
          <span className={cx('flex flex-col gap-1', size === 3 && 'md:w-1/3')}>
            <span className="text-[48px] leading-[50px] font-semibold tracking-[-0.03em] tabular-nums">
              <CountUp value={d.weekCritical} />
              <span className="t-body ml-2 font-medium text-muted">critical</span>
            </span>
            <span className={cx('t-small-strong', d.weekOpen ? 'text-critical' : 'text-ok')}>{d.weekOpen ? `${d.weekOpen} still open` : 'All fixed and closed'}</span>
          </span>
          <span className="flex flex-1 flex-col justify-end gap-2" role="img" aria-label="Alerts per day, last 7 days">
            <span className="flex h-28 items-end gap-2">
              {d.days7.map((x, i) => (
                <span key={x.from} className="mx-auto flex h-full w-full max-w-[26px] flex-1 flex-col justify-end gap-[3px]">
                  {x.c + x.m + x.n === 0 ? (
                    <span className="h-1.5 rounded-full bg-[var(--grid)]" />
                  ) : (
                    <>
                      {x.n > 0 && <span className="anim-grow-y rounded-[5px] bg-[var(--neutral-state)] opacity-40" style={{ height: `${(x.n / peak) * 100}%`, ...stagger(i) }} />}
                      {x.m > 0 && <span className="anim-grow-y rounded-[5px] bg-major-fill" style={{ height: `${(x.m / peak) * 100}%`, ...stagger(i) }} />}
                      {x.c > 0 && <span className="anim-grow-y rounded-[5px] bg-critical" style={{ height: `${(x.c / peak) * 100}%`, ...stagger(i) }} />}
                    </>
                  )}
                </span>
              ))}
            </span>
            <span className="flex gap-2">
              {d.days7.map((x) => (
                <span key={x.from} className={cx('t-small flex-1 text-center text-[11px]', x.from === today ? 'font-semibold text-ink' : 'text-muted')}>
                  {x.from === today ? 'Today' : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][new Date(x.from + 5.5 * HOUR).getUTCDay()]}
                </span>
              ))}
            </span>
          </span>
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
          <h2 className="t-small-strong text-muted">Top alerts this week</h2>
          <Link to="/dashboard/tickets?tab=all" className="t-small-strong flex items-center gap-1 text-brand-text hover:underline">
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
          <p className="t-body rounded-[16px] bg-sunken px-5 py-4 text-muted">Nothing serious this week.</p>
        )}
      </div>
    ),
  },
};

const DEFAULTS: Record<string, Slot[]> = {
  qc: [
    { id: 'frames', size: 3 },
    { id: 'start', size: 1 },
    { id: 'fix', size: 1 },
    { id: 'yarn', size: 1 },
    { id: 'hints', size: 3 },
    { id: 'causes', size: 1 },
    { id: 'calendar', size: 1 },
    { id: 'activity', size: 1 },
  ],
  supervisor: [
    { id: 'frames', size: 3 },
    { id: 'start', size: 1 },
    { id: 'fix', size: 1 },
    { id: 'repeat', size: 1 },
    { id: 'activity', size: 2 },
    { id: 'calendar', size: 1 },
  ],
  plant: [
    { id: 'week', size: 3 },
    { id: 'topAlerts', size: 3 },
    { id: 'start', size: 1 },
    { id: 'yarn', size: 1 },
    { id: 'causes', size: 1 },
  ],
};
const defaultsFor = (role: string) => DEFAULTS[role] ?? DEFAULTS.qc;
const key = (u: User) => `qc.board.v1.${u.id}`;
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
  return { layout, save, reset, editing, setEditing };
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
  const d = useBoardData(s, now, user);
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


