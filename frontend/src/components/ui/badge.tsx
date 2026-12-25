import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
  {
    variants: {
      variant: {
        default: 'bg-slate-800 text-[#F8FAFC] border border-slate-700',
        live: 'bg-red-500/15 text-[#EF4444] border border-red-500/30',
        success: 'bg-emerald-500/15 text-[#22C55E] border border-emerald-500/30',
        info: 'bg-sky-500/15 text-[#38BDF8] border border-sky-500/30',
        warning: 'bg-amber-500/15 text-[#F59E0B] border border-amber-500/30',
        muted: 'bg-slate-800/80 text-[#94A3B8] border border-slate-700/60',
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
