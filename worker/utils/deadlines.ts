import type { DeadlineKind, ScheduledDeadline } from '../types/env';

/**
 * Replaces any existing deadlines matching `kind` and inserts the newly scheduled deadline.
 */
export function upsertDeadline(
  deadlines: ScheduledDeadline[],
  next: Omit<ScheduledDeadline, 'id'>,
): ScheduledDeadline[] {
  const filtered = deadlines.filter((d) => d.kind !== next.kind);
  return [
    ...filtered,
    {
      ...next,
      id: `${next.kind}:${next.atMs}:${next.revision ?? 0}`,
    },
  ];
}

export function removeDeadlinesByKind(
  deadlines: ScheduledDeadline[],
  kinds: readonly DeadlineKind[],
): ScheduledDeadline[] {
  const removeSet = new Set(kinds);
  return deadlines.filter((d) => !removeSet.has(d.kind));
}

export function popDueDeadlines(
  deadlines: ScheduledDeadline[],
  nowMs: number,
): { due: ScheduledDeadline[]; remaining: ScheduledDeadline[] } {
  const due: ScheduledDeadline[] = [];
  const remaining: ScheduledDeadline[] = [];

  for (const d of deadlines) {
    if (d.atMs <= nowMs) {
      due.push(d);
    } else {
      remaining.push(d);
    }
  }
  due.sort((a, b) => a.atMs - b.atMs);
  return { due, remaining };
}

export async function syncStorageAlarm(
  storage: DurableObjectStorage,
  deadlines: readonly ScheduledDeadline[],
): Promise<void> {
  if (deadlines.length === 0) {
    await storage.deleteAlarm();
    return;
  }
  let earliest = deadlines[0].atMs;
  for (let i = 1; i < deadlines.length; i++) {
    if (deadlines[i].atMs < earliest) {
      earliest = deadlines[i].atMs;
    }
  }
  await storage.setAlarm(earliest);
}
