export function BrandMark() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {/* PreLab mark: a sketched path (small dots) reaching the real result (large dot). */}
      <rect width="100" height="100" rx="8" fill="#0f6b62" />
      <circle cx="23" cy="77" r="6.5" fill="#fff" opacity=".45" />
      <circle cx="38" cy="63" r="7.5" fill="#fff" opacity=".65" />
      <circle cx="53" cy="50" r="8.5" fill="#fff" opacity=".85" />
      <circle cx="72" cy="31" r="15" fill="#fff" />
    </svg>
  );
}

// PreLab wordmark: logo mark + name, sized by the parent's font-size.
// Single source for the brand lockup (home and onboarding).
export function Wordmark() {
  return (
    <span className="wordmark inline-flex items-center gap-[0.4em] text-text [&_svg]:w-[1em] [&_svg]:h-[1em] [&_svg]:shrink-0">
      <BrandMark />
      PreLab
    </span>
  );
}
