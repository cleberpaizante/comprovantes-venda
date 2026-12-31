import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Comprovante de Venda",
  description: "Vendas e comprovantes sem valor fiscal",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
