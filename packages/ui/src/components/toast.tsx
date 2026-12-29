'use client';
import { CircleCheck, X } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useUiText } from '../lib/lang';
import { IconButton } from './button';

const STAYS_MS = 7000;
interface Message {
  id: number;
  text: string;
}

const ToastContext = createContext<(text: string) => void>(() => {});
/** `toast('...')` says that something worked. A failure never goes here: it stays beside its cause. */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const nextId = useRef(0);
  const show = useCallback((text: string) => {
    const id = nextId.current++;
    // Two at most. A third would cover the work.
    setMessages((all) => [...all.slice(-1), { id, text }]);
  }, []);
  const close = useCallback(
    (id: number) => setMessages((all) => all.filter((m) => m.id !== id)),
    [],
  );
  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* Always on the page: a screen reader announces changes only inside a region it knows. */}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-20 z-(--z-index-toast) flex flex-col items-center gap-2 md:bottom-6"
      >
        {messages.map((m) => (
          <Toast key={m.id} message={m} onClose={close} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ message, onClose }: { message: Message; onClose: (id: number) => void }) {
  const text = useUiText();
  // It waits while someone is reading it.
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => onClose(message.id), STAYS_MS);
    return () => clearTimeout(timer);
  }, [held, message.id, onClose]);
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- it only listens, the button inside acts
    <div
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="on-frame pointer-events-auto flex max-w-xl animate-dialog-in items-start gap-2.5 rounded-panel border border-frame-line bg-frame py-1.5 ps-4 pe-1.5 text-on-frame shadow-dialog"
    >
      <CircleCheck aria-hidden className="mt-2.5 size-4 shrink-0 text-frame-accent md:mt-1.5" />
      <p className="py-1.5 md:py-0.5">{message.text}</p>
      <IconButton
        label={text.closeMessage}
        side="top"
        className="text-on-frame-muted not-aria-disabled:hover:bg-frame-active not-aria-disabled:hover:text-on-frame md:size-7"
        onClick={() => onClose(message.id)}
      >
        <X aria-hidden />
      </IconButton>
    </div>
  );
}
