'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogIn, LogOut, Radio, ShieldCheck, Trophy, User } from 'lucide-react';
import { useAuth } from '@/providers/AuthProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function Navbar() {
  const pathname = usePathname();
  const { user, logout, isLoading } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#0B1120]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#22C55E] text-[#052E16]">
              <Trophy className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-base font-bold tracking-tight text-[#F8FAFC] sm:text-lg">
              Krikbuzz <span className="text-[#22C55E]">Live</span>
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 sm:flex">
            <Link
              href="/"
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] ${
                pathname === '/'
                  ? 'bg-[#1E293B] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Live Matches
            </Link>
            <Link
              href="/matches/demo"
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] ${
                pathname?.startsWith('/matches/')
                  ? 'bg-[#1E293B] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              <Radio className="h-3.5 w-3.5 text-[#EF4444]" aria-hidden="true" />
              Match Centre
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {isLoading ? (
            <div className="h-9 w-24 animate-pulse rounded-lg bg-slate-800" />
          ) : user ? (
            <div className="flex items-center gap-2.5">
              <div className="hidden items-center gap-2 rounded-lg border border-slate-800 bg-[#111827] px-3 py-1.5 sm:flex">
                <User className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                <span className="text-xs font-medium text-[#F8FAFC]">{user.name}</span>
                {user.role === 'admin' && (
                  <Badge variant="info" className="px-1.5 py-0 text-[10px]">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    Admin
                  </Badge>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={logout}
                aria-label="Log out"
              >
                <LogOut className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sign Out</span>
              </Button>
            </div>
          ) : (
            <Button asChild size="sm">
              <Link href="/auth">
                <LogIn className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Sign In
              </Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
