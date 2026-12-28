import { AreaScene, Button, cn, SKY } from '@madar/ui';
import { Brand } from './components/brand';

/** An empty plot. Used by both sites, so it links only to the start. */
export default function NotFound() {
  return (
    <div className={cn(SKY, 'flex min-h-dvh flex-col')}>
      <div className="mx-auto w-full max-w-6xl px-5 pt-5 text-action">
        <Brand />
      </div>
      <main className="mx-auto my-auto w-full max-w-6xl px-5 py-12">
        <h1 className="text-title font-bold text-action">مفيش حاجة في العنوان ده</h1>
        <p className="pt-1 pb-6 text-h2">ممكن يكون الرابط قديم أو مكتوب غلط.</p>
        <Button asChild variant="primary">
          <a href="/">ارجع للرئيسية</a>
        </Button>
      </main>
      <AreaScene scene="empty" className="h-40 w-full md:h-56" />
      <div className="h-16 bg-frame" />
    </div>
  );
}
