// Overview: the first page of the dashboard. The plant head gets his own (dashboard/plant.tsx);
// the QC manager and supervisors get the team overview (dashboard/home.tsx).
// MessageList is shared with the Messages page.
import { Link } from 'react-router-dom';
import type { Ticket } from '../engine/types';
import { useUser } from '../store/store';
import { type Message } from '../engine/selectors';
import { hhmm } from '../engine/time';
import { cx } from '../ui/primitives';
import { PlantHome } from './plant';
import { TeamOverview } from './home';

export function Overview() {
  const user = useUser('dash');
  if (user.role === 'plant') return <PlantHome />;
  return <TeamOverview />;
}

/** Messages, newest first: who, how, what, and whether it went out or came back. */
export function MessageList({ items, showFrame }: { items: (Message & { t?: Ticket })[]; showFrame?: boolean }) {
  return (
    <ol className="flex flex-col">
      {items.map((m, i) => (
        <li key={i} className="grid grid-cols-[44px_20px_minmax(0,1fr)] gap-x-2 border-b border-line py-2 last:border-b-0">
          <span className="t-data pt-0.5 text-[12px] text-muted">{hhmm(m.at)}</span>
          <span aria-label={m.dir === 'out' ? 'Sent' : 'Answer'} className={cx('t-small-strong pt-px text-center', m.dir === 'out' ? 'text-brand-text' : 'text-ok')}>
            {m.dir === 'out' ? '→' : '←'}
          </span>
          <span className="min-w-0">
            <span className="t-small-strong block">
              {m.dir === 'out' ? `To ${m.who}` : m.who}
              {showFrame && m.t && (
                <Link to={`/dashboard/tickets/${m.t.id}`} className="t-small ml-2 text-muted hover:underline">
                  {m.t.frameId}
                </Link>
              )}
            </span>
            <span className="t-small block text-ink">{m.text}</span>
            <span className="t-small block text-muted">{m.how}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
