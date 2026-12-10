import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Unlock Radar — Solana Streamflow Cliff & Post-Claim Evidence",
  description:
    "Transaction-backed Solana Streamflow unlock monitoring with CoinGecko market context, clickable Solscan receipts, and deterministic historical replay.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
