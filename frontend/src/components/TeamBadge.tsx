'use client';

import React, { useState } from 'react';
import { getTeamMeta } from '@/lib/cricketUi';
import { cn } from '@/lib/utils';

export function TeamBadge({
  name,
  logoUrl,
  size = 'md',
  className,
}: {
  name: string;
  logoUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const meta = getTeamMeta(name);

  const sizeClass =
    size === 'xs'
      ? 'h-5 w-5 text-[9px]'
      : size === 'sm'
        ? 'h-7 w-7 text-[10px]'
        : size === 'lg'
          ? 'h-11 w-11 text-sm'
          : 'h-9 w-9 text-xs';

  if (logoUrl && !imgFailed) {
    return (
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-kb-border bg-kb-surface',
          sizeClass,
          className,
        )}
      >
        <img
          src={logoUrl}
          alt={`${name} crest`}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-lg border font-score font-bold tracking-wider shadow-sm',
        sizeClass,
        className,
      )}
      style={{
        backgroundColor: `${meta.accentColor}1F`,
        borderColor: `${meta.accentColor}55`,
        color: meta.accentColor,
      }}
    >
      {meta.code.slice(0, 4)}
    </span>
  );
}
