'use client'

import { CheckCircle2, CloudOff, Database, Info, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { COPY, type Lang } from '@/lib/i18n'
import type { ProviderStatus } from '@/lib/routing/types'

interface InfoDialogProps {
  status: ProviderStatus | null
  lang: Lang
}

export function InfoDialog({ status, lang }: InfoDialogProps) {
  const t = COPY[lang]
  const used = status?.dailyUsed ?? 0
  const limit = status?.dailyLimit ?? 250
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0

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
          <div className="flex items-center justify-between rounded-xl border border-border bg-muted/50 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold">
              {status?.googleConfigured ? (
                <>
                  <CheckCircle2 className="size-4 text-emerald-500" />
                  <span>{t.googleActive}</span>
                </>
              ) : (
                <>
                  <CloudOff className="size-4 text-amber-500" />
                  <span>{t.googleFallback}</span>
                </>
              )}
            </div>
            <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
              {used} / {limit}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="size-3.5 text-primary" />
                {t.quotaLabel}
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

          {!status?.googleConfigured && (
            <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground leading-relaxed">
              {t.setupNote}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
