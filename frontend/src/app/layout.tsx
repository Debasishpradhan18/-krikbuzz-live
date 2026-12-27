import type { Metadata, Viewport } from 'next';
import { Barlow_Condensed, Inter } from 'next/font/google';
import './globals.css';
import { PwaManager } from '@/components/PwaManager';
import { AuthProvider } from '@/providers/AuthProvider';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { ToastProvider } from '@/providers/ToastProvider';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-barlow',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Krikbuzz Live — Beyond Scores. Beyond the Game.',
  description:
    'AI-Powered Real-Time Cricket Intelligence and Fan Engagement Platform with live ball-by-ball updates, analytics, predictions, and grounded AI insights.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Krikbuzz Live',
  },
};

export const viewport: Viewport = {
  themeColor: '#060F1D',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${barlowCondensed.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-kb-bg font-sans text-kb-text antialiased selection:bg-kb-green/30">
        <ThemeProvider>
          <AuthProvider>
            <ToastProvider>
              {children}
              <PwaManager />
            </ToastProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
