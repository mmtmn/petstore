import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Simulação PetCare',
  description: 'Simulação determinística de uma loja para animais de estimação',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
