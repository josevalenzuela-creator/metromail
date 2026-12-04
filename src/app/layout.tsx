import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MetroMail AI',
  description: 'MetroMail AI: correo inteligente para gerencias. Smart Inbox, seguimientos, tareas del equipo y SLA de respuesta en un solo lugar.',
  robots: { index: false, follow: false },
  icons: { icon: [{ url: '/favicon-32.png', sizes: '32x32', type: 'image/png' }], apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#F3F3F4' }, { media: '(prefers-color-scheme: dark)', color: '#08080A' }],
};

// Aplica el tema antes de pintar para evitar parpadeos.
const themeScript = `try{var t=JSON.parse(localStorage.getItem('metromail.prefs.v1')||'{}').theme||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'}catch(e){document.documentElement.dataset.theme='light'}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CL" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <link rel="preload" href="/fonts/jakarta.woff2" as="font" type="font/woff2" crossOrigin="" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body><div id="root">{children}</div></body>
    </html>
  );
}
