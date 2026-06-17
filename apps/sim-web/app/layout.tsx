import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pet Store loves you! ❤️',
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
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
