import type { HumanCheck } from './ports';

const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

interface Answer {
  success: boolean;
  hostname?: string;
  'error-codes'?: string[];
}

/** `hostname`: the site the token must come from. Null where Cloudflare's test keys are used. */
export function turnstile(secret: string, hostname: string | null): HumanCheck {
  return {
    async verify(token, ip) {
      // Longer than any token Cloudflare makes.
      if (token.length > 2048) return 'failed';
      try {
        const reply = await fetch(VERIFY, {
          method: 'POST',
          body: new URLSearchParams({ secret, response: token, ...(ip && { remoteip: ip }) }),
          signal: AbortSignal.timeout(5000),
        });
        if (!reply.ok) return 'unavailable';
        const answer = await reply.json<Answer>();
        if (answer.success) return !hostname || answer.hostname === hostname ? 'passed' : 'failed';
        return answer['error-codes']?.includes('internal-error') ? 'unavailable' : 'failed';
      } catch {
        return 'unavailable';
      }
    },
  };
}
