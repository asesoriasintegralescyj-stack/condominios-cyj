import type { Metadata, Viewport } from 'next'

export const metadata: Metadata = {
  title: 'OT Móvil - Condominios CyJ',
  description: 'Registro móvil de órdenes de trabajo con fotos antes/después',
  manifest: '/manifest-movil.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'OT Móvil',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#0f766e',
}

export default function MovilLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <noscript>
        <div style={{ fontFamily: 'system-ui, sans-serif', padding: '24px', textAlign: 'center', background: '#f8fafc', color: '#0f172a' }}>
          Esta aplicación necesita JavaScript activado para funcionar. Actívalo en tu navegador y recarga la página.
        </div>
      </noscript>
      {children}
    </>
  )
}
