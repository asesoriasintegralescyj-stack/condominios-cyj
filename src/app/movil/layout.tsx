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
  return children
}
