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
  title: 'Routempo — İstanbul Rota & Çıkış Saati',
  description:
    'İstanbul toplu taşıma, otobüs, metro, vapur ve araç rotalarını tek ekranda çıkış saatine göre karşılaştır.',
  metadataBase: new URL('https://routempo.beydahsaglam.com'),
  openGraph: {
    title: 'Routempo — İstanbul',
    description: 'Ne zaman çıkmalı? İstanbul toplu taşıma ve araç rotalarını tek bakışta karşılaştır.',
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
    <html lang="tr" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="font-sans antialiased overflow-x-clip">
        <ThemeProvider>
          {children}
          <Toaster position="bottom-right" richColors closeButton />
        </ThemeProvider>
      </body>
    </html>
  )
}
