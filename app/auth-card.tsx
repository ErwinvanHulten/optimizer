import { Logo, APP_NAME } from './components';

export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div className="card" style={{ width: '100%', maxWidth: 420, padding: 32, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="row" style={{ gap: 10 }}><Logo dark /><span className="badge-app" style={{ marginLeft: 0 }}>{APP_NAME}</span></div>
        <h1 style={{ fontSize: 24 }}>{title}</h1>
        {children}
      </div>
    </main>
  );
}
