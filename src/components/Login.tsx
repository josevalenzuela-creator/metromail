'use client';
import { GoogleLogo, LockSimple } from '@phosphor-icons/react';
import { BrandMark, Wordmark } from './ui';

export default function Login({ error }: { error?: string }) {
  return (
    <main className="app" style={{ alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
      <section className="card" style={{ width: '100%', maxWidth: 440, padding: '36px 32px 28px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="sb-brand" style={{ padding: 0 }}><BrandMark size={36} /><Wordmark /></div>
        <div>
          <h1 className="page-title" style={{ fontSize: 30, lineHeight: 1.15 }}>Leído no es gestionado.</h1>
          <p className="page-sub" style={{ marginTop: 8 }}>Tus cuentas de Gmail en un Smart Inbox con estados de gestión, seguimientos, tareas del equipo y tu SLA de respuesta.</p>
        </div>
        {error && <div className="banner" role="alert"><div className="banner-in"><span className="grow">{error}</span></div></div>}
        <a className="btn btn-primary btn-lg btn-block" href="/api/auth/login"><GoogleLogo size={19} weight="bold" aria-hidden="true" /><span className="btn-label">Entrar con Google</span></a>
        <p className="field-hint" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><LockSimple size={15} aria-hidden="true" style={{ flex: 'none', marginTop: 2 }} />Pediremos permiso para leer, organizar y enviar correo en tu nombre. MetroMail nunca ve tu contraseña y la IA nunca envía por su cuenta.</p>
      </section>
    </main>
  );
}
