import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';

import { es } from '@/shared/lib/i18n/es';
import { THEME_INIT_SCRIPT } from '@/shared/ui/theme';

import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: { default: es.appName, template: `%s · ${es.appName}` },
  description: 'Panel de métricas de redes sociales',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="es"
      // On mobile the fixed bottom bar must not cover what the browser scrolls to on focus.
      className={`${geistSans.variable} ${geistMono.variable} h-full scroll-pb-16 antialiased md:scroll-pb-0`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-bg font-sans text-text">{children}</body>
    </html>
  );
}
