import { requireUser } from '@/lib/auth';
import { Logo, APP_NAME } from '../components';

export default async function Portal() {
  await requireUser();
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div className="card" style={{ maxWidth: 480, padding: 32, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="row" style={{ gap: 10 }}><Logo dark /><span className="badge-app" style={{ marginLeft: 0 }}>{APP_NAME}</span></div>
        <h1 style={{ fontSize: 24 }}>Je klantportaal komt eraan</h1>
        <p className="small" style={{ fontSize: 15, lineHeight: 1.5 }}>Hier zie je straks je resultaten en de kansen die we voor je vinden.</p>
        <form action="/auth/signout" method="post"><button className="btn ghost" type="submit">Uitloggen</button></form>
      </div>
    </main>
  );
}
