import type { Metadata } from "next";
import { Inter, Outfit } from "next/font/google";
import "./globals.css";
import { SITE_URL } from "./site-url";
import { MotionController } from "./motion";

const inter = Inter({ subsets: ["latin"], variable: "--type-inter" });
const outfit = Outfit({ subsets: ["latin"], variable: "--type-outfit" });

export const metadata: Metadata = {
  title: "Unlock Radar | Solana unlock monitor",
  description: "Get early warnings on large Solana token unlocks and follow verified on-chain receipts.",
  metadataBase: new URL(SITE_URL),
  alternates: { types: { "application/rss+xml": "/feed.xml" } },
  openGraph: {
    title: "Unlock Radar",
    description: "Early warnings for large Solana token unlocks, with receipts you can verify on-chain.",
    url: "/",
    siteName: "Unlock Radar",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "Unlock Radar", description: "Early warnings for large Solana token unlocks, with on-chain receipts." },
};

// Runs before first paint. Motion stays off without JavaScript or when the
// visitor prefers reduced motion, so content is never hidden by default.
const MOTION_SCRIPT = "try{if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion')}catch(e){}";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable + " " + outfit.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: MOTION_SCRIPT }} /></head>
      <body>{children}<MotionController /></body>
    </html>
  );
}
