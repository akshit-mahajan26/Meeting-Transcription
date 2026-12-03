/** The product logo: four waveform bars in the brand gradient. */
import { useId } from "react";

export function BrandMark({ size = 24 }: { size?: number }) {
  const gradientId = useId();
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={`url(#${gradientId})`} strokeWidth="2.8" strokeLinecap="round">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#6366F1" />
            <stop offset="0.55" stopColor="#8B5CF6" />
            <stop offset="1" stopColor="#EC4899" />
          </linearGradient>
        </defs>
        <path d="M4 10v4M9 6v12M14 8v8M19 11v2" />
      </svg>
    </span>
  );
}
