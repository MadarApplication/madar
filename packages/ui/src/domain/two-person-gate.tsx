import { UsersRound } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * Replaces an action the current person may not take because someone else must (BR-24, 29, 56).
 * This explains the rule. The server is what enforces it.
 */
export function TwoPersonGate({
  blockedBecause,
  whoCan,
  children,
}: {
  /** Null when this person may act. */
  blockedBecause: string | null;
  whoCan: string;
  children: ReactNode;
}) {
  if (!blockedBecause) return children;
  return (
    <div className="flex gap-2.5 rounded-control bg-sunken px-3.5 py-2.5">
      <UsersRound aria-hidden className="mt-1 size-4 shrink-0 text-icon" />
      <p>
        <b className="font-medium">{blockedBecause}</b> {whoCan}
      </p>
    </div>
  );
}
