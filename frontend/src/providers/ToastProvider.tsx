'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastContextValue {
  pushToast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

let toastSeq = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      const id = toastSeq++;
      setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
      setTimeout(() => dismiss(id), 4500);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-4 left-3 right-3 z-50 mx-auto flex w-[calc(100vw-24px)] max-w-sm flex-col gap-2 sm:left-auto sm:right-4 sm:mx-0 sm:w-full"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-kb-surface px-4 py-3 text-sm text-kb-text shadow-lg ${
              toast.kind === 'success'
                ? 'border-kb-green/45'
                : toast.kind === 'error'
                  ? 'border-kb-live/45'
                  : 'border-kb-cyan/45'
            }`}
          >
            {toast.kind === 'success' && (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-kb-green" aria-hidden="true" />
            )}
            {toast.kind === 'error' && (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-kb-live" aria-hidden="true" />
            )}
            {toast.kind === 'info' && (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-kb-cyan" aria-hidden="true" />
            )}
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-kb-muted hover:text-kb-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
