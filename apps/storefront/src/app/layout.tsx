import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VitrinePro | Sua loja",
  description: "Confira produtos e faça pedidos diretamente com a loja.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
