import { ImageResponse } from "next/og";

export const alt = "Unlock Radar: early warnings for large Solana token unlocks";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#f7f7f2", color: "#141722", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 38, fontWeight: 700 }}>
          <div style={{ width: 54, height: 54, borderRadius: 27, border: "5px solid #253fe4", display: "flex" }} />
          Unlock Radar
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 96, fontWeight: 800, letterSpacing: -4, lineHeight: 1 }}>See the unlock coming.</div>
          <div style={{ fontSize: 34, color: "#505567" }}>Solana token unlock warnings with on-chain receipts.</div>
        </div>
        <div style={{ display: "flex", fontSize: 26, color: "#253fe4", fontWeight: 600 }}>Market data powered by CoinGecko · Streamflow on Solana</div>
      </div>
    ),
    size,
  );
}
