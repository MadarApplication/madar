/**
 * The orbit beside the name. It is a placeholder until the owner supplies the drawn logo, and is
 * never mirrored. The words are given, because the public site is Arabic whatever the workspace is.
 */
export function Brand({ name = 'مدار', suffix }: { name?: string; suffix?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <OrbitMark />
      <span className="flex items-baseline gap-2 whitespace-nowrap">
        <span className="text-[1.1875rem] leading-tight font-semibold">{name}</span>
        {suffix && <span className="text-caption opacity-75">{suffix}</span>}
      </span>
    </span>
  );
}

export const OrbitMark = () => (
  <svg aria-hidden width="26" height="26" viewBox="0 0 26 26" fill="none" className="shrink-0">
    <circle
      cx="13"
      cy="13"
      r="9.5"
      strokeWidth="2.6"
      strokeDasharray="45 15"
      strokeLinecap="round"
      transform="rotate(-20 13 13)"
      className="stroke-accent in-[.on-frame]:stroke-frame-accent"
    />
    <circle cx="20.6" cy="7.2" r="2.9" fill="currentColor" />
    <circle cx="13" cy="13" r="2.6" fill="currentColor" />
  </svg>
);
