import { formatClock } from '../lib/format';
import { useNow } from '../lib/hooks';

/**
 * Hour-meter style counter that ticks every second. It is hidden from the
 * accessibility tree's live announcements (a clock that speaks every second
 * helps nobody); the surrounding label carries the meaning.
 */
export function DowntimeClock({ since, className }: { since: string; className?: string }) {
  const now = useNow(1000);
  return (
    <time className={className} dateTime={since} aria-live="off">
      {formatClock(since, now)}
    </time>
  );
}
