/** The name set in type. The drawn logo replaces this once the owner supplies the file. */
export function Brand({ suffix }: { suffix?: string }) {
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="border-b-2 border-frame-accent text-h1 leading-tight font-bold">مدار</span>
      {suffix && <span className="text-caption">{suffix}</span>}
    </span>
  );
}
