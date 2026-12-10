import type { Metadata } from "next";
import { Inter, Outfit } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--type-inter" });
const outfit = Outfit({ subsets: ["latin"], variable: "--type-outfit" });

export const metadata: Metadata = {
  title: "Unlock Radar | Solana unlock monitor",
  description: "Get early warnings on large Solana token unlocks and follow verified on-chain receipts.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={inter.variable + " " + outfit.variable}><body>{children}</body></html>;
}
