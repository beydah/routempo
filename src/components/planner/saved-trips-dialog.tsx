'use client'

import { ArrowRight, Bookmark, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { COPY, type Lang } from '@/lib/i18n'
import type { Place } from '@/lib/routing/types'

export interface SavedCommute {
  id: string
  from: Place
  to: Place
  savedAt: number
}

interface SavedTripsDialogProps {
  trips: SavedCommute[]
  lang: Lang
  onLoad: (trip: SavedCommute) => void
  onDelete: (id: string) => void
}

export function SavedTripsDialog({ trips, lang, onLoad, onDelete }: SavedTripsDialogProps) {
  const t = COPY[lang]

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title={t.saved}
          aria-label={t.saved}
          className="relative"
        >
          <Bookmark className="size-4" />
          {trips.length > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground tabular-nums">
              {trips.length}
            </span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bookmark className="size-4 text-primary" />
            <span>{t.saved}</span>
          </DialogTitle>
        </DialogHeader>

        {trips.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">{t.noSaved}</p>
        ) : (
          <ul className="space-y-2 max-h-72 overflow-y-auto">
            {trips.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2"
              >
                <button
                  type="button"
                  onClick={() => onLoad(item)}
                  className="flex flex-1 items-center gap-1.5 min-w-0 text-left text-xs font-semibold text-foreground hover:text-primary cursor-pointer"
                >
                  <span className="truncate">{item.from.short || item.from.name.split(',')[0]}</span>
                  <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                  <span className="truncate">{item.to.short || item.to.name.split(',')[0]}</span>
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Sil"
                  onClick={() => onDelete(item.id)}
                  className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
