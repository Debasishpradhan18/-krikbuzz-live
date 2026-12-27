import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide',
  {
    variants: {
      variant: {
        default: 'bg-kb-elevated text-kb-text border border-kb-border',
        live: 'bg-kb-live/15 text-kb-live border border-kb-live/35',
        success: 'bg-kb-green/15 text-kb-green border border-kb-green/35',
        info: 'bg-kb-cyan/15 text-kb-cyan border border-kb-cyan/35',
        warning: 'bg-kb-warning/15 text-kb-warning border border-kb-warning/35',
        muted: 'bg-kb-elevated/80 text-kb-muted border border-kb-border',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
