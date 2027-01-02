'use client';
import { referenceResponse } from '@madar/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

interface Turnstile {
  render(node: HTMLElement, options: Record<string, unknown>): string;
  reset(widget: string): void;
  remove(widget: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<Turnstile> | undefined;

/** Added by our own script, so the content security policy lets it in (`strict-dynamic`). */
function load() {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve(window.turnstile!);
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(new Error('Turnstile did not load'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * The check on a public form. It shows only when Cloudflare needs the visitor to do something. Each
 * token works once, so call `reset` after every attempt.
 */
export function useHumanCheck(enabled = true) {
  const { data } = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
    enabled,
  });
  const siteKey = enabled ? data?.humanCheckSiteKey : null;
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const token = useRef('');
  const widget = useRef<string>(null);

  useEffect(() => {
    if (!siteKey || !node) return;
    let gone = false;
    const forget = () => (token.current = '');
    load().then(
      (turnstile) => {
        if (gone) return;
        widget.current = turnstile.render(node, {
          sitekey: siteKey,
          appearance: 'interaction-only',
          callback: (value: string) => (token.current = value),
          'expired-callback': forget,
          'error-callback': forget,
        });
      },
      // Without a token the server refuses, and the form says so.
      forget,
    );
    return () => {
      gone = true;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
      forget();
    };
  }, [siteKey, node]);

  return {
    widget: siteKey ? <div ref={setNode} /> : null,
    headers: (): Record<string, string> =>
      token.current ? { 'x-turnstile-token': token.current } : {},
    reset: () => {
      token.current = '';
      if (widget.current) window.turnstile?.reset(widget.current);
    },
  };
}
