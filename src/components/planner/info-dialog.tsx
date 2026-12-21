'use client'

import { CheckCircle2, Database, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Info } from 'lucide-react'
import { COPY, type Lang } from '@/lib/i18n'
import type { ProviderStatus } from '@/lib/routing/types'

interface InfoDialogProps {
  status: ProviderStatus | null
  lang: Lang
}

export function InfoDialog({ status, lang }: InfoDialogProps) {
  const t = COPY[lang]
  const active = status?.activeProvider ?? 'ibb-gtfs'
  const isHere = active === 'here'
  const isGoogle = active === 'google'

  const used = isGoogle ? (status?.dailyUsed ?? 0) : isHere ? (status?.hereDailyUsed ?? 0) : 0
  const limit = isGoogle
    ? (status?.dailyLimit ?? 250)
    : isHere
      ? (status?.hereDailyLimit ?? 800)
      : 0
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0

  const stopsLabel = status?.ibbStats
    ? `${status.ibbStats.routes.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US')} ${lang === 'tr' ? 'hat' : 'lines'} · ${status.ibbStats.stops.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US')} ${lang === 'tr' ? 'durak' : 'stops'}`
    : null

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title={t.info}
          aria-label={t.info}
        >
          <Info className="size-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Database className="size-4 text-primary" />
            <span>{t.providerTitle}</span>
          </DialogTitle>
          <DialogDescription>{t.attributions}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* Built-in official İBB GTFS status */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/50 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
              <span>
                {isGoogle
                  ? t.googleActive
                  : isHere
                    ? lang === 'tr'
                      ? 'HERE v8 canlı (Kartsız Limited Plan)'
                      : 'HERE v8 live (No-card Limited Plan)'
                    : lang === 'tr'
                      ? 'İBB Resmi GTFS aktif (Sınırsız)'
                      : 'Official İBB GTFS active (Unlimited)'}
              </span>
            </div>
            {stopsLabel && !isGoogle && !isHere && (
              <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums shrink-0">
                {stopsLabel}
              </span>
            )}
            {(isGoogle || isHere) && (
              <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums shrink-0">
                {used} / {limit}
              </span>
            )}
          </div>

          {(isGoogle || isHere) && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="size-3.5 text-primary" />
                  {isGoogle ? t.quotaLabel : lang === 'tr' ? 'Günlük HERE kotası' : 'Daily HERE budget'}
                </span>
                <span className="font-mono tabular-nums">{pct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          {!isGoogle && !isHere && (
            <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground leading-relaxed space-y-1.5">
              <p>
                {lang === 'tr'
                  ? 'Tüm İETT otobüsleri, Metrobüs, Metro İstanbul, Marmaray ve vapur hatları doğrudan yerleşik İBB Açık Veri GTFS motoruyla kartsız ve sınırsız çalışır.'
                  : 'All IETT buses, Metrobus, Metro Istanbul, Marmaray, and ferries run unlimited via the built-in official IBB GTFS engine.'}
              </p>
              <p>
                {lang === 'tr'
                  ? 'İsteğe bağlı canlı trafik için kredi kartsız HERE Limited Plan (HERE_API_KEY) veya Google Routes (GOOGLE_MAPS_API_KEY) eklenebilir.'
                  : 'Optionally add a no-card HERE_API_KEY (Limited Plan) or GOOGLE_MAPS_API_KEY in Vercel for live traffic.'}
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
