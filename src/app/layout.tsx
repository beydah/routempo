import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { Toaster } from 'sonner'
import { ThemeProvider } from '@/components/theme-provider'
import './globals.css'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin', 'latin-ext'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: 'Routempo — İstanbul Zaman & Enerji Rota Planlayıcı',
  description:
    'İstanbul toplu taşıma, otobüs, metro, tramvay, metrobüs, minibüs, vapur, bisiklet ve araç için en iyi çıkış saatini ve en az yorucu rotayı bul.',
  metadataBase: new URL('https://routempo.beydahsaglam.com'),
  openGraph: {
    title: 'Routempo — İstanbul',
    description: 'Ne zaman çıkmalı? İstanbul için en iyi zaman & enerji rota optimizasyonu.',
    type: 'website',
    locale: 'tr_TR',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f8f7' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0f0e' },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="tr"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      <body className="font-sans antialiased overflow-x-clip">
        <ThemeProvider>
          {children}
          <Toaster position="top-center" richColors closeButton />
        </ThemeProvider>
      </body>
    </html>
  )
}
