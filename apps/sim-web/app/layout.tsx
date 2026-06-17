import './globals.css';
import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  preload: false,
  variable: '--font-ui',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  preload: false,
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'Pet Store',
  description: 'Simulação determinística de uma loja para animais de estimação',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/petstore-icon-192.png', type: 'image/png', sizes: '192x192' },
    ],
    shortcut: '/favicon.ico',
    apple: '/apple-touch-icon.png',
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html className={`${inter.variable} ${jetbrainsMono.variable}`} lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
