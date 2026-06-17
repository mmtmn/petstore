import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'PetCare Simulation',
  description: 'Deterministic pet store operations simulation',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
