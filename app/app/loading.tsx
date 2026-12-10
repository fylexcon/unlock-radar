import { Brand } from "../brand";

export default function Loading() {
  return (
    <main className="shell">
      <header className="topbar"><Brand /></header>
      <h1 className="monitor-title">Unlock monitor</h1>
      <div className="loading-card" role="status">Loading the latest feed…</div>
    </main>
  );
}
