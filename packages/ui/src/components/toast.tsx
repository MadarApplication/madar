'use client';
import { CircleCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '../lib/cn';
import { Button } from './button';

const STAYS_MS = 7000;

/**
 * Says that something worked, over whatever is on screen. It waits while someone is reading it.
 * A failure never goes here: it stays beside what failed.
 */
export function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  // The text stays while the toast leaves.
  const [shown, setShown] = useState(message);
  if (message !== null && message !== shown) setShown(message);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (message === null || held) return;
    const timer = setTimeout(onClose, STAYS_MS);
    return () => clearTimeout(timer);
  }, [message, held, onClose]);

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-(--z-index-toast) flex justify-center lg:bottom-8"
    >
      {shown !== null && (
        <div
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onAnimationEnd={() => message === null && setShown(null)}
          className={cn(
            'on-frame pointer-events-auto flex max-w-xl items-start gap-3 rounded-panel bg-frame py-3 ps-5 pe-3 text-on-action shadow-dialog',
            message === null ? 'animate-dialog-out' : 'animate-dialog-in',
          )}
        >
          <CircleCheck aria-hidden className="mt-2 size-5 shrink-0" />
          <p className="py-1.5 font-semibold">{shown}</p>
          <Button
            variant="quiet"
            size="icon"
            aria-label="اقفل الرسالة"
            className="text-on-frame hover:bg-frame-raised"
            onClick={onClose}
          >
            <X aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
