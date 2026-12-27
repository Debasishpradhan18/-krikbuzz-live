import React from 'react';
import { cn } from '@/lib/utils';

export function BrandLogo({
  compact = false,
  showTagline = false,
  className,
}: {
  compact?: boolean;
  showTagline?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex items-center gap-1.5 sm:gap-2.5 select-none', className)}>
      <div className="relative flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg sm:rounded-xl border border-kb-green/40 bg-kb-elevated shadow-sm">
        <svg
          viewBox="0 0 36 36"
          className="h-5 w-5 sm:h-6 sm:w-6"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Three sleek cricket stumps forming intelligence bars */}
          <rect x="8.5" y="13" width="2.5" height="14" rx="1.25" fill="#00E676" />
          <rect x="16.75" y="8" width="2.5" height="19" rx="1.25" fill="#00B8F5" />
          <rect x="25" y="11" width="2.5" height="16" rx="1.25" fill="#00E676" />
          {/* Telemetry bail pulse connecting wickets */}
          <path
            d="M7 10.5L12.5 8.5L18 11L23.5 7.5L29 9.5"
            stroke="#00E676"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Live orb accent */}
          <circle cx="28.5" cy="8.5" r="2.5" fill="#00B8F5" />
        </svg>
      </div>
      {!compact && (
        <div className="flex flex-col leading-none">
          <div className="flex items-center gap-1 sm:gap-1.5">
            <span className="font-score text-base font-extrabold tracking-wide text-kb-text sm:text-xl">
              KRIKBUZZ
            </span>
            <span className="rounded bg-kb-green/15 px-1 sm:px-1.5 py-0.5 font-score text-[10px] sm:text-[11px] font-bold tracking-wider text-kb-green border border-kb-green/30">
              LIVE
            </span>
          </div>
          {showTagline && (
            <span className="mt-0.5 text-[10px] font-medium tracking-wide text-kb-muted">
              Beyond Scores. Beyond the Game.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
