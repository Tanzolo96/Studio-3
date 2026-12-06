// Plant head (Mohit) on the dashboard: information only (no decisions here): the top alerts of the last week,
// who answers how fast, and what is live now; then the same monthly report the QC manager sees. Priya's and Krish's screens are elsewhere and untouched.

import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from '@carbon/icons-react';
import type { MillState, Ticket } from '../engine/types';
import { useDispatch, useMillState, useNow, useUser } from '../store/store';
import { failWord, frameWord, limitFor, limitText, roundKg, userName, withUnit } from '../engine/reducer';
import { insights } from '../engine/insights';
import { frameAlerts, frameCase, lastFrameDecision, plantCases, releaseCase, type FrameCase, type PlantCase, type ReleaseCase } from '../engine/plant';
import { TEST } from '../engine/vocab';
import { DAY, HOUR, ago, dateTime, dayMonth, hhmm, mill, millDayKey } from '../engine/time';
import { cx, SeverityBadge } from '../ui/primitives';
import { ReadingGauge } from '../ui/cards';
import { CountUp } from '../ui/charts';
import { CauseStrip, DeadlineCells, DecisionPanel, KgBlocks, stagger } from '../ui/plant';
import { Drawer, Greeting } from './home';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekday = (t: number) => WEEKDAYS[new Date(t + 5.5 * HOUR).getUTCDay()];

function Section({ title, sub, aside, children, className, i = 0 }: { title: string; sub?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; i?: number }) {
  return (
    <section className={cx('anim-in flex min-w-0 flex-col rounded-[12px] border border-line bg-raised p-5', className)} style={stagger(i)}>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="t-label text-muted">{title}</h2>
          {sub && <p className="t-small mt-1 text-muted">{sub}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="t-small-strong flex shrink-0 items-center gap-1 rounded-[4px] text-brand-text hover:underline">
      {children} <ArrowRight size={14} />
    </Link>
  );
}

// ---------- case questions, shared by the home and the case page ----------
export function caseQuestion(c: PlantCase) {
  if (c.kind === 'release') return `Release ${roundKg(c.kg)} kg of ${c.hold.frameId} to ${c.product?.buyer ?? 'the buyer'}?`;
  return `${c.frameId} keeps failing. Overhaul it, or fix how it's run?`;
}

export function PlantHome() {
  const s = useMillState();
  const now = useNow();
  const user = useUser('dash');
  const [open, setOpen] = useState<string | null>(null);
  const week = s.tickets.filter((t) => t.createdAt > now - 7 * DAY && t.createdAt <= now);
  const serious = week.filter((t) => t.severity !== 'minor');
  const crit = week.filter((t) => t.severity === 'critical');
  const stillOpen = serious.filter((t) => t.status !== 'closed').length;
  const starts = serious.filter((t) => t.workingAt).map((t) => (t.workingAt! - t.alertAt) / 60000).sort((a, b) => a - b);
  const startMed = starts.length ? starts[Math.floor(starts.length / 2)] : undefined;
  const kgs = crit.filter((t) => t.affectedKg !== undefined).map((t) => t.affectedKg!);
  const kg = kgs.length ? Math.round(kgs.reduce((a, b) => a + b, 0) / kgs.length) : undefined;
  // The last seven mill days, oldest first, with how many alerts of each kind.
  const today = mill(millDayKey(now));
  const days = Array.from({ length: 7 }, (_, i) => {
    const from = today - (6 - i) * DAY;
    const ts = s.tickets.filter((t) => t.createdAt >= from && t.createdAt < from + DAY && t.createdAt <= now);
    return { from, c: ts.filter((t) => t.severity === 'critical').length, m: ts.filter((t) => t.severity === 'major').length, n: ts.filter((t) => t.severity === 'minor').length };
  });
  const peak = Math.max(3, ...days.map((d) => d.c + d.m + d.n));
  const SEV = { critical: 0, major: 1, minor: 2 } as const;
  const top = serious.sort((a, b) => SEV[a.severity] - SEV[b.severity] || (b.affectedKg ?? 0) - (a.affectedKg ?? 0) || b.createdAt - a.createdAt).slice(0, 6);
  const picked = s.tickets.find((t) => t.id === open);

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-8">
      <Greeting now={now} user={user} right={<TextLink to="/dashboard/report">Monthly report</TextLink>} />

      {/* the week, at a glance */}
      <section className="anim-in grid gap-8 rounded-[24px] border border-line bg-raised p-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]" aria-label="This week">
        <div className="flex flex-col justify-between gap-6">
          <div>
            <p className="t-small text-muted">This week</p>
            <p className="mt-1 text-[56px] leading-[56px] font-semibold tracking-[-0.03em] tabular-nums">
              <CountUp value={crit.length} />
              <span className="t-section ml-3 font-medium text-muted">critical alert{crit.length === 1 ? '' : 's'}</span>
            </p>
            <p className={cx('t-body mt-2', stillOpen ? 'font-semibold text-critical' : 'text-ok')}>{stillOpen ? `${stillOpen} still open` : 'All fixed and closed'}</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[14px] bg-sunken px-4 py-3">
              <p className={cx('t-section tabular-nums', startMed !== undefined && startMed > 5 ? 'text-critical' : 'text-ink')}>{startMed !== undefined ? `${Math.round(startMed)} min` : '–'}</p>
              <p className="t-small text-muted">to start fixing · target 5</p>
            </div>
            <div className="rounded-[14px] bg-sunken px-4 py-3">
              <p className="t-section tabular-nums">{kg !== undefined ? `${kg} kg` : '–'}</p>
              <p className="t-small text-muted">yarn per alert · was 250</p>
            </div>
          </div>
        </div>
        <div className="flex flex-col justify-end gap-3" role="img" aria-label="Alerts per day, last 7 days">
          <div className="flex h-40 items-end gap-3">
            {days.map((d, i) => (
              <div key={d.from} className="mx-auto flex h-full w-full max-w-[28px] flex-1 flex-col justify-end gap-[3px]">
                {d.c + d.m + d.n === 0 ? (
                  <span className="h-1.5 rounded-full bg-[var(--grid)]" />
                ) : (
                  <>
                    {d.n > 0 && <span className="anim-grow-y rounded-[6px] bg-[var(--neutral-state)] opacity-40" style={{ height: `${(d.n / peak) * 100}%`, ...stagger(i) }} />}
                    {d.m > 0 && <span className="anim-grow-y rounded-[6px] bg-major-fill" style={{ height: `${(d.m / peak) * 100}%`, ...stagger(i) }} />}
                    {d.c > 0 && <span className="anim-grow-y rounded-[6px] bg-critical" style={{ height: `${(d.c / peak) * 100}%`, ...stagger(i) }} />}
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-3">
            {days.map((d) => (
              <span key={d.from} className={cx('t-small flex-1 text-center', d.from === today ? 'font-semibold text-ink' : 'text-muted')}>
                {d.from === today ? 'Today' : weekday(d.from).slice(0, 3)}
              </span>
            ))}
          </div>
          <div className="t-small flex gap-4 text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-critical" />Critical</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-major-fill" />Major</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-[var(--neutral-state)] opacity-40" />Minor</span>
          </div>
        </div>
      </section>

      {/* the alerts that mattered: one card each, the story opens on demand */}
      <section className="flex flex-col gap-3" aria-label="Top alerts this week">
        <div className="flex items-end justify-between">
          <h2 className="t-small-strong text-muted">Top alerts this week</h2>
          <TextLink to="/dashboard/tickets?tab=all">All past alerts</TextLink>
        </div>
        {top.length ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {top.map((t, i) => (
              <AlertCard key={t.id} s={s} t={t} now={now} i={i} onOpen={() => setOpen(t.id)} />
            ))}
          </div>
        ) : (
          <p className="t-body rounded-[16px] bg-sunken px-5 py-4 text-muted">Nothing serious this week.</p>
        )}
      </section>

      <Drawer
        open={!!picked}
        title="What happened"
        onClose={() => setOpen(null)}
        footer={picked ? <TextLink to={`/dashboard/tickets/${picked.id}`}>Full alert</TextLink> : undefined}
      >
        {picked && <AlertStory s={s} t={picked} now={now} />}
      </Drawer>
    </div>
  );
}

/** One alert as a card: the frame, what failed, and a small journey bar (wait, then fixing). */
function AlertCard({ s, t, now, i, onOpen }: { s: MillState; t: Ticket; now: number; i: number; onOpen: () => void }) {
  const r = t.readings[0];
  const what = r ? `${failWord(limitFor(s, t.productId, r), r.test, r.value)} · ${withUnit(r.test, r.value)}` : t.title;
  const falseAlarm = t.closeReason === 'sample_error';
  const wait = t.workingAt ? (t.workingAt - t.alertAt) / 60000 : (now - t.alertAt) / 60000;
  const fix = t.fixedAt && t.workingAt ? (t.fixedAt - t.workingAt) / 60000 : t.workingAt ? (now - t.workingAt) / 60000 : 0;
  const total = Math.max(1, wait + fix);
  const late = wait > 5;
  const critical = t.severity === 'critical';
  const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.max(1, Math.round(m))} min`);
  return (
    <button
      type="button"
      onClick={onOpen}
      style={stagger(i)}
      className="anim-in group flex flex-col gap-4 rounded-[20px] border border-line bg-raised p-5 text-left transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-sheet"
    >
      <span className="flex items-start justify-between gap-3">
        <span className={cx('grid size-12 shrink-0 place-items-center rounded-[14px] text-[20px] font-bold tabular-nums', critical ? 'bg-critical-soft text-critical' : 'bg-major-soft text-major')}>{Number(t.frameId.slice(3))}</span>
        <span className="flex items-center gap-2">
          <span className={cx('t-small-strong rounded-full px-3 py-1', t.status === 'closed' ? 'bg-ok-soft text-ok' : 'bg-critical-soft text-critical')}>{t.status === 'closed' ? 'Closed' : 'Open'}</span>
          <ArrowRight size={16} className="text-muted transition-transform group-hover:translate-x-0.5" aria-label="Read what happened" />
        </span>
      </span>
      <span>
        <span className="t-body-strong block">{what}</span>
        <span className="t-small text-muted">
          {weekday(t.createdAt).slice(0, 3)} {dayMonth(t.createdAt)} · {hhmm(t.createdAt)}
        </span>
      </span>
      <span className="flex flex-col gap-2">
        <span className="flex h-2.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
          <span className={cx('anim-grow-x h-full', late ? 'bg-critical' : 'bg-[var(--ok)]')} style={{ width: `${Math.max(4, (wait / total) * 100)}%` }} />
          {fix > 0 && <span className="anim-grow-x h-full bg-[var(--neutral-state)] opacity-50" style={{ width: `${(fix / total) * 100}%`, ...stagger(2) }} />}
        </span>
        <span className="t-small flex justify-between text-muted">
          <span className={late ? 'font-semibold text-critical' : 'text-ok'}>Started in {mins(wait)}</span>
          <span>{falseAlarm ? 'false alarm' : t.fixedAt ? `fixed in ${mins(fix)}` : t.status === 'closed' ? 'closed' : t.workingAt ? 'being fixed' : 'not started'}</span>
        </span>
      </span>
    </button>
  );
}

/** One alert told in plain sentences: what the lab found, who picked it up, what they found, how it ended. */
function AlertStory({ s, t, now }: { s: MillState; t: Ticket; now: number }) {
  const name = (n?: string) => (n ? userName(s, n) : 'Someone');
  const when = (at: number) => `${weekday(at).slice(0, 3)} ${dayMonth(at)} at ${hhmm(at)}`;
  const r = t.readings[0];
  const tester = r?.resultId ? s.results.find((x) => x.id === r.resultId)?.by : undefined;
  const product = s.products.find((p) => p.id === t.productId);
  const limit = r ? limitFor(s, t.productId, r) : undefined;
  const wait = t.workingAt ? Math.round((t.workingAt - t.alertAt) / 60000) : undefined;
  const fix = t.fixedAt && t.workingAt ? Math.round((t.fixedAt - t.workingAt) / 60000) : undefined;
  const fixer = name(t.fixedBy ?? t.seenBy);
  const where = [t.part && `in the ${t.part.toLowerCase()}`, t.cause && `the cause was ${t.cause.toLowerCase()}`].filter(Boolean).join(', and ');
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SeverityBadge level={t.severity} />
        <h3 className="t-section">
          {frameWord(t.frameId)} · {t.title}
        </h3>
      </div>
      <div className="t-body flex max-w-[62ch] flex-col gap-3">
        <p>
          On {when(t.createdAt)},{' '}
          {r && t.test ? (
            <>
              the lab found a failed {TEST[t.test].name.toLowerCase()} test on {frameWord(t.frameId)}: it read <b>{withUnit(r.test, r.value)}</b>
              {limit ? <>, outside the limit of {limitText(limit)}</> : null}.
            </>
          ) : (
            <>
              {name(t.raisedBy)} raised a problem on {frameWord(t.frameId)}: {t.title.toLowerCase()}.
            </>
          )}{' '}
          The frame was running Lot {t.lotId}
          {product ? ` (${product.name})` : ''}.{tester ? ` ${name(tester)} did the test.` : ''}
        </p>
        <p>
          {wait !== undefined ? (
            <>
              {name(t.seenBy)} started fixing it {wait <= 0 ? 'straight away' : `${wait} minute${wait === 1 ? '' : 's'} later`},{' '}
              <span className={wait > 5 ? 'font-semibold text-critical' : 'font-semibold text-ok'}>{wait > 5 ? 'later than the 5-minute target' : 'within the 5-minute target'}</span>.
            </>
          ) : (
            <span className="font-semibold text-critical">Nobody has started fixing it yet.</span>
          )}
        </p>
        {t.fixedAt && (
          <p>
            It was fixed in <b>{fix ?? '–'} minutes</b>. {t.note ? <>{fixer} said: “{t.note}”. </> : null}
            {where ? `The problem was ${where}. ` : ''}
            {t.affectedKg !== undefined ? `About ${t.affectedKg} kg of yarn was made on this lot before the fix.` : ''}
          </p>
        )}
        <p>
          {t.status === 'closed' ? (
            t.fixConfirmedAt ? (
              <>The lab re-tested the frame on {when(t.fixConfirmedAt)}. It passed, and the alert was <b>closed</b>.</>
            ) : (
              <>The alert was <b>closed</b>{t.closedAt ? ` on ${when(t.closedAt)}` : ''}.</>
            )
          ) : t.status === 'fixed' ? (
            <>It is now waiting for the lab to re-test the frame.</>
          ) : (
            <span className="font-semibold text-critical">The alert is still open, {ago(now - t.createdAt)} after it started.</span>
          )}
        </p>
      </div>
    </div>
  );
}

// ---------- case page ----------
export function CasePage() {
  const { id = '' } = useParams();
  const s = useMillState();
  const now = useNow();
  const hold = s.holds.find((h) => h.id === id);
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-5">
      <Link to="/dashboard" className="t-small-strong anim-in flex items-center gap-1 self-start text-brand-text hover:underline">
        <ArrowLeft size={14} /> Overview
      </Link>
      {hold ? <ReleaseCasePage s={s} c={releaseCase(s, hold, now)} now={now} /> : s.frames.some((f) => f.id === id) ? <FrameCasePage s={s} c={frameCase(s, id, now)} now={now} /> : <p className="t-body">This case no longer exists.</p>}
    </div>
  );
}

function CaseLayout({ title, by, evidence, panel }: { title: string; by: ReactNode; evidence: ReactNode; panel: ReactNode }) {
  return (
    <>
      <header className="anim-in">
        <h1 className="t-page">{title}</h1>
        <p className="t-small mt-1 text-muted">{by}</p>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">{evidence}</div>
        <aside className="anim-in flex flex-col gap-4 rounded-[12px] border border-line-strong bg-raised p-5 lg:sticky lg:top-4" style={stagger(1)}>
          {panel}
        </aside>
      </div>
    </>
  );
}

function ReleaseCasePage({ s, c, now }: { s: MillState; c: ReleaseCase; now: number }) {
  const dispatch = useDispatch();
  const user = useUser('dash');
  const nav = useNavigate();
  const pending = c.hold.status === 'on_hold' && c.hold.decisions.at(-1)?.needsApproval && !c.hold.decisions.at(-1)?.approvedBy && !c.hold.decisions.at(-1)?.sentBack;
  const t = c.ticket;
  const r = t?.readings.at(-1);
  const rule = t && r ? limitFor(s, t.productId, r) : undefined;
  const retestReq = s.requests.filter((q) => q.holdId === c.hold.id && q.resultId).at(-1);
  const retest = retestReq ? s.results.find((x) => x.id === retestReq.resultId) : undefined;
  const history = frameAlerts(s, c.hold.frameId, now - 30 * DAY, now).length;
  const before = s.holds.filter((h) => h.frameId === c.hold.frameId && h.id !== c.hold.id && h.decisions.some((d) => d.approvedBy));
  const kg = roundKg(c.kg);
  const buyer = c.product?.buyer ?? 'the buyer';
  const last = c.hold.decisions.at(-1);
  const out = (word: string) => (
    <>
      <p className="t-section">{word}</p>
      <p className="t-small text-muted">Saved under your name at {hhmm(now)}. Priya sees it on the held yarn page and the ticket.</p>
      <button type="button" onClick={() => nav('/dashboard')} className="t-small-strong inline-flex items-center gap-1 self-start text-brand-text hover:underline">
        Back to overview <ArrowRight size={14} />
      </button>
    </>
  );
  const done = !pending
    ? c.hold.status === 'released'
      ? out(`Released ${kg} kg to ${buyer}.`)
      : last?.sentBack
        ? out('Sent back to Priya.')
        : last?.outcome === 'retest'
          ? out('Re-test asked. The lab has it.')
          : out('Already decided.')
    : undefined;
  return (
    <CaseLayout
      title={caseQuestion(c)}
      by={
        <>
          {userName(s, c.askedBy)} asks, {dateTime(c.askedAt)} · {c.hold.frameId}, Lot {c.hold.lotId}, {c.product?.name}
        </>
      }
      evidence={
        <>
          <Section i={0} title="How far off the limit">
            <div className="grid gap-5 sm:grid-cols-2">
              {r && <ReadingGauge test={r.test} value={r.value} min={rule?.min} max={rule?.max} />}
              {retest ? <ReadingGauge test={retest.test} value={retest.value} min={rule?.min} max={rule?.max} /> : <div className="flex flex-col justify-center gap-1 rounded-[10px] border border-dashed border-line-strong p-4"><p className="t-small-strong">No passed re-test</p><p className="t-small text-muted">{c.hold.retest === 'pending' ? 'A re-test is with the lab.' : 'The held cones were not re-tested yet.'}</p></div>}
            </div>
            <p className="t-small mt-3 text-muted">{r ? `Failing test at ${hhmm(r.at)}${retest ? `, re-test at ${hhmm(retest.at)}` : ''}.` : ''}</p>
          </Section>
          <Section i={1} title="What's at stake">
            <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div>
                <p className="t-stat">
                  <CountUp value={kg} ms={400} /> <span className="t-body text-muted">kg on hold</span>
                </p>
                <KgBlocks kg={c.kg} className="mt-3" />
              </div>
              <div className="flex flex-col gap-2">
                <p className="t-small-strong">{buyer}</p>
                <DeadlineCells at={c.deadline} now={now} label="Dispatch" />
                {c.deadline && <p className="t-small text-muted">{dateTime(c.deadline)}</p>}
              </div>
            </div>
          </Section>
          <Section i={2} title={`Why ${userName(s, c.askedBy).split(' ')[0]} asks`}>
            <blockquote className="t-body border-l border-line-strong pl-4">“{c.reason}”</blockquote>
          </Section>
          <Section i={3} title="This frame before">
            <p className="t-small text-muted">
              {history} critical or major alert{history === 1 ? '' : 's'} on {c.hold.frameId} in 30 days. {before.length ? `You approved ${before.length} release${before.length > 1 ? 's' : ''} from this frame before.` : 'No earlier releases against a failed test from this frame.'}
            </p>
          </Section>
        </>
      }
      panel={
        <DecisionPanel
          question="Your decision"
          done={done}
          options={[
            { key: 'release', title: `Release ${kg} kg to ${buyer}`, consequence: `Ships ${c.deadline ? dayMonth(c.deadline) : 'as planned'}. Logged as your override of the failed test.`, needsReason: true },
            { key: 'retest', title: 'Ask for a re-test first', consequence: 'The lab gets an urgent request, due in 20 min. The lot stays on hold.', needsReason: false },
            { key: 'back', title: 'Send back to Priya', consequence: 'She decides reprocess or lower grade instead.', needsReason: true },
          ]}
          onDecide={(k, reason) => {
            if (k === 'release') dispatch({ type: 'hold/approve', holdId: c.hold.id, reason, by: user.id });
            else if (k === 'retest') dispatch({ type: 'hold/retest', holdId: c.hold.id, by: user.id });
            else dispatch({ type: 'hold/sendBack', holdId: c.hold.id, reason, by: user.id });
          }}
        />
      }
    />
  );
}

function FrameCasePage({ s, c, now }: { s: MillState; c: FrameCase; now: number }) {
  const dispatch = useDispatch();
  const user = useUser('dash');
  const nav = useNavigate();
  const since = mill(millDayKey(now)) - 35 * DAY;
  const all = frameAlerts(s, c.frameId, since, now);
  const roving = all.filter((a) => a.afterRoving).length;
  const causes = new Map<string, number>();
  all.forEach(({ t }) => t.cause && causes.set(t.cause, (causes.get(t.cause) ?? 0) + 1));
  const insight = insights(s, now).find((x) => x.kind === 'Repeat pattern' && x.target.endsWith(c.frameId));
  // Bad yarn this frame made between each failed test and its fix (from the record).
  const fixed = c.alerts.filter((t) => t.fixedAt);
  const kg = fixed.reduce((n, t) => n + ((s.products.find((p) => p.id === t.productId)?.kgPerHour ?? 25) * (t.fixedAt! - t.alertAt)) / HOUR, 0);
  const rovingPattern = roving >= Math.ceil(all.length / 2);
  const cause = c.topCause?.toLowerCase() ?? 'the main cause';
  const decided = lastFrameDecision(s, c.frameId);
  const openCase = plantCases(s, now).some((x) => x.id === c.frameId);
  const points = roving >= Math.ceil(all.length / 2) ? 'the changeover' : c.topCauseCount >= Math.ceil(all.length / 2) ? `one cause: ${c.topCause?.toLowerCase()}` : 'no single cause';
  const [justDecided, setJust] = useState<string | null>(null);
  const done = justDecided || (!openCase && decided) ? (
    <>
      <p className="t-section">{justDecided ?? 'Already decided.'}</p>
      <p className="t-small text-muted">{decided ? `“${decided.reason}” · ${dateTime(decided.at)}` : ''}</p>
      <p className="t-small text-muted">It comes back here if {c.frameId} fails again.</p>
      <button type="button" onClick={() => nav('/dashboard')} className="t-small-strong inline-flex items-center gap-1 self-start text-brand-text hover:underline">
        Back to overview <ArrowRight size={14} />
      </button>
    </>
  ) : undefined;
  return (
    <CaseLayout
      title={`${c.frameId} keeps failing. Overhaul it, or fix how it's run?`}
      by={<>{c.alerts.length} critical or major alerts in 30 days · about {roundKg(kg)} kg made between failed tests and fixes</>}
      evidence={
        <>
          <Section i={0} title="When it failed" sub={`The pattern points to ${points}.`}>
            <CauseStrip s={s} frameIds={[c.frameId]} since={since} now={now} width={760} />
            <p className="t-body mt-1">
              {roving ? (
                <>
                  <span className="font-semibold">{roving} of {all.length}</span> failures came within 2 hours of a roving change.
                </>
              ) : (
                'None of the failures followed a roving change.'
              )}
            </p>
          </Section>
          <Section i={1} title="Causes recorded when it was fixed">
            <ul className="flex flex-col gap-2">
              {[...causes.entries()].sort((a, b) => b[1] - a[1]).map(([cause, n]) => (
                <li key={cause} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                  <span className="t-small">{cause}</span>
                  <span className="flex items-center gap-2">
                    <span className="flex gap-[3px]">
                      {Array.from({ length: n }, (_, k) => (
                        <span key={k} className="size-2.5 rounded-[2px] bg-ink" />
                      ))}
                    </span>
                    <span className="t-data w-5 text-right text-[13px]">{n}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Section>
          <Section i={2} title="What it cost">
            <p className="t-stat">
              <CountUp value={roundKg(kg)} ms={400} /> <span className="t-body text-muted">kg made between failed tests and fixes, {fixed.length} alerts, last 30 days</span>
            </p>
            <KgBlocks kg={kg} className="mt-3" />
          </Section>
          {insight && (
            <Section i={3} title="AI · repeat pattern" sub={`${insight.confidence}% confidence · based on ${insight.basis.toLowerCase()}`} aside={<TextLink to={`/dashboard/machines/${c.frameId}`}>See the machine</TextLink>}>
              <p className="t-body-strong">{insight.title}</p>
              <p className="t-small mt-1 text-muted">{insight.body}</p>
            </Section>
          )}
        </>
      }
      panel={
        <DecisionPanel
          question="Your decision"
          done={done}
          options={[
            rovingPattern
              ? { key: 'procedure', title: 'Fix the changeover procedure', consequence: 'A draft check after every roving change. Priya writes it into the shift routine.', needsReason: true }
              : { key: 'procedure', title: `Fix the cause: ${cause}`, consequence: `Priya runs a root-cause check on ${cause} with the people involved and reports back.`, needsReason: true },
            { key: 'overhaul', title: `Plan an overhaul of ${c.frameId}`, consequence: `The frame stops for maintenance. Lot ${s.frames.find((f) => f.id === c.frameId)?.lotId} runs on its sister frames meanwhile.`, needsReason: true },
            { key: 'watch', title: 'Keep watching', consequence: `Nothing changes. This comes back if ${c.frameId} fails again.`, needsReason: true },
          ]}
          onDecide={(k, reason) => {
            dispatch({ type: 'frame/decide', frameId: c.frameId, outcome: k as 'procedure' | 'overhaul' | 'watch', reason, by: user.id });
            setJust(k === 'procedure' ? (rovingPattern ? 'Changeover procedure fix asked.' : `Root-cause fix on ${cause} asked.`) : k === 'overhaul' ? `Overhaul of ${c.frameId} planned.` : 'Watching.');
          }}
        />
      }
    />
  );
}

