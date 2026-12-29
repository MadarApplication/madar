import { Button } from '@madar/ui';
import { Brand } from './components/brand';
import { getWords } from './i18n/server';

/** Used by both sites, so it links only to the start. */
export default async function NotFound() {
  const { brand, notFound: words } = await getWords();
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <div className="mx-auto w-full max-w-6xl px-5 pt-4">
        <Brand name={brand} />
      </div>
      <main className="m-auto flex max-w-md flex-col items-center px-5 py-12 text-center">
        <OffOrbit />
        <h1 className="pt-5 text-display font-semibold text-balance">{words.title}</h1>
        <p className="pt-1 pb-6 text-lead text-muted">{words.text}</p>
        <Button asChild variant="primary">
          <a href="/">{words.home}</a>
        </Button>
      </main>
    </div>
  );
}

/** The mark of the site, with its dot gone astray. */
const OffOrbit = () => (
  <svg aria-hidden width="96" height="72" viewBox="0 0 96 72" fill="none">
    <circle cx="40" cy="40" r="27" strokeWidth="5" className="stroke-line-strong" />
    <circle cx="40" cy="40" r="5" className="fill-line-strong" />
    <circle cx="82" cy="12" r="7" className="fill-accent" />
  </svg>
);
