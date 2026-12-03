export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#6366F1" strokeWidth="2.8" strokeLinecap="round">
        <path d="M4 10v4M9 6v12M14 8v8M19 11v2" />
      </svg>
    </span>
  );
}
