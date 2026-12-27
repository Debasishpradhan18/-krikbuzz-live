import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/providers/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        kb: {
          bg: 'var(--kb-bg)',
          surface: 'var(--kb-bg-secondary)',
          card: 'var(--kb-card)',
          elevated: 'var(--kb-elevated)',
          border: 'var(--kb-border)',
          text: 'var(--kb-text)',
          muted: 'var(--kb-text-secondary)',
          green: 'var(--kb-green)',
          'green-ink': 'var(--kb-green-ink)',
          cyan: 'var(--kb-cyan)',
          live: 'var(--kb-live)',
          warning: 'var(--kb-warning)',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'Inter', 'system-ui', 'sans-serif'],
        score: ['var(--font-barlow)', '"Barlow Condensed"', 'var(--font-inter)', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
