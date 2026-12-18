import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AuraModa",
  description: "Moda, beleza e estilo para todos os momentos.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
