/** Pitchline identity: the app icon and the "pitchline" wordmark sitting on its own blue line. */
export const BRAND = { name: 'Pitchline', navy: '#1D1D1F', blue: '#0071E3' };

export function BrandIcon({ size = 32, className = '' }) {
  return <img src="/favicon.svg" alt="" width={size} height={size} className={`shrink-0 rounded-[22%] border border-[var(--border)] shadow-[0_1px_2px_rgba(0,0,0,0.15)] ${className}`} />;
}

/** Wordmark in live text so it uses the app font and adapts to dark mode. Size it with font-size (text-*). */
export function Wordmark({ className = '' }) {
  return (
    <span className={`relative inline-block pb-[0.22em] font-bold lowercase leading-none tracking-[-0.035em] text-slate-900 dark:text-white ${className}`} aria-label={BRAND.name} role="img">
      <span aria-hidden>pitchline</span>
      <span aria-hidden className="absolute bottom-0 left-0 right-[-0.08em] h-[0.085em] rounded-full bg-brand-600 dark:bg-brand-500" />
      <span aria-hidden className="absolute bottom-[-0.065em] right-[-0.16em] h-[0.215em] w-[0.215em] rounded-full bg-brand-600 dark:bg-brand-500" />
    </span>
  );
}
