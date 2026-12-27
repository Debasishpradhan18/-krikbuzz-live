'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2, ShieldAlert } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { ApiClientError } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export function AuthForm({ initialMode = 'login' }: { initialMode?: 'login' | 'signup' }) {
  const router = useRouter();
  const { login, signup } = useAuth();
  const { pushToast } = useToast();

  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (mode === 'signup' && trimmedName.length === 0) {
      setError('Please enter your display name.');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        const loggedIn = await login(trimmedEmail, password);
        pushToast(`Welcome back, ${loggedIn.name}!`, 'success');
      } else {
        const created = await signup(trimmedName, trimmedEmail, password);
        pushToast(`Account created! Welcome to Krikbuzz Live, ${created.name}.`, 'success');
      }
      router.push('/');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to reach server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      <div className="text-center">
        <div className="mb-3 flex justify-center">
          <BrandLogo showTagline />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-kb-text">
          {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create your fan account'}
        </h1>
        <p className="mt-1.5 text-sm text-kb-muted">
          Predict overs, join live fan chat, and ask the AI match assistant.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 gap-1 rounded-lg bg-kb-surface p-1 border border-kb-border">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan ${
                mode === 'login'
                  ? 'bg-kb-elevated text-kb-text'
                  : 'text-kb-muted hover:text-kb-text'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`rounded-md py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan ${
                mode === 'signup'
                  ? 'bg-kb-elevated text-kb-text'
                  : 'text-kb-muted hover:text-kb-text'
              }`}
            >
              Create Account
            </button>
          </div>
          <CardTitle className="sr-only">
            {mode === 'login' ? 'Login form' : 'Signup form'}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-name" className="block text-xs font-medium text-kb-muted">
                  Display Name
                </label>
                <Input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Virat Fan"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-kb-muted">
                Email Address
              </label>
              <Input
                id="auth-email"
                type="email"
                autoComplete="email"
                placeholder="fan@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-medium text-kb-muted">
                Password
              </label>
              <div className="relative">
                <Input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-kb-muted hover:text-kb-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-kb-live/40 bg-kb-live/10 p-3 text-xs text-kb-live"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-kb-live" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {mode === 'login' ? 'Sign In' : 'Create Fan Account'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
