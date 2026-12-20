'use client'

import * as React from 'react'
import { format, parseISO, addDays, startOfDay } from 'date-fns'
import { tr, enUS } from 'date-fns/locale'
import { Calendar as CalendarIcon, Clock, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { COPY, type Lang } from '@/lib/i18n'
import { istanbulClock, istanbulDay, MINUTE_MS, nextSlot } from '@/lib/routing/time'
import { cn } from '@/lib/utils'

const TIME_OPTIONS: string[] = Array.from({ length: 96 }, (_, i) => {
  const h = String(Math.floor(i / 4)).padStart(2, '0')
  const m = String((i % 4) * 15).padStart(2, '0')
  return `${h}:${m}`
})

interface DateTimePickerProps {
  date: string
  startTime: string
  endTime: string
  lang: Lang
  onChange: (next: { date: string; startTime: string; endTime: string }) => void
}

export function DateTimePicker({
  date,
  startTime,
  endTime,
  lang,
  onChange,
}: DateTimePickerProps) {
  const [calOpen, setCalOpen] = React.useState(false)
  const t = COPY[lang]
  const locale = lang === 'tr' ? tr : enUS

  const todayIso = istanbulDay(Date.now())
  const tomorrowIso = istanbulDay(Date.now() + 86_400_000)

  const selectedDateObj = React.useMemo(() => {
    try {
      return parseISO(date)
    } catch {
      return new Date()
    }
  }, [date])

  const minDateObj = React.useMemo(() => startOfDay(parseISO(todayIso)), [todayIso])
  const maxDateObj = React.useMemo(() => addDays(minDateObj, 90), [minDateObj])

  const formattedDate = React.useMemo(() => {
    if (date === todayIso) return t.today
    if (date === tomorrowIso) return t.tomorrow
    return format(selectedDateObj, 'd MMM', { locale })
  }, [date, todayIso, tomorrowIso, selectedDateObj, locale, t.today, t.tomorrow])

  const applyPreset = (preset: 'now' | 'morning' | 'evening') => {
    const now = Date.now()
    if (preset === 'now') {
      const s = nextSlot(now, 15, 5)
      const e = s + 60 * MINUTE_MS
      onChange({
        date: istanbulDay(s),
        startTime: istanbulClock(s),
        endTime: istanbulClock(e),
      })
      return
    }
    const targetStart = preset === 'morning' ? '07:00' : '17:00'
    const targetEnd = preset === 'morning' ? '09:00' : '19:00'
    const candidateMs = Date.parse(`${todayIso}T${targetStart}:00+03:00`)
    const targetDate = candidateMs > now + 5 * MINUTE_MS ? todayIso : tomorrowIso
    onChange({ date: targetDate, startTime: targetStart, endTime: targetEnd })
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
        <Popover open={calOpen} onOpenChange={setCalOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              aria-label={lang === 'tr' ? 'Tarih seç' : 'Pick date'}
              className="h-9 w-full justify-start gap-1.5 px-2.5 text-xs font-semibold tabular-nums"
            >
              <CalendarIcon className="size-3.5 text-primary shrink-0" />
              <span className="truncate">{formattedDate}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-2.5">
            <div className="flex items-center gap-1.5 pb-2 mb-1 border-b border-border">
              <Button
                type="button"
                size="sm"
                variant={date === todayIso ? 'default' : 'secondary'}
                className="flex-1 h-7 text-xs"
                onClick={() => {
                  onChange({ date: todayIso, startTime, endTime })
                  setCalOpen(false)
                }}
              >
                {t.today}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={date === tomorrowIso ? 'default' : 'secondary'}
                className="flex-1 h-7 text-xs"
                onClick={() => {
                  onChange({ date: tomorrowIso, startTime, endTime })
                  setCalOpen(false)
                }}
              >
                {t.tomorrow}
              </Button>
            </div>
            <Calendar
              mode="single"
              locale={locale}
              selected={selectedDateObj}
              disabled={{ before: minDateObj, after: maxDateObj }}
              onSelect={(day) => {
                if (!day) return
                const iso = format(day, 'yyyy-MM-dd')
                onChange({ date: iso, startTime, endTime })
                setCalOpen(false)
              }}
            />
          </PopoverContent>
        </Popover>

        <Select
          value={startTime}
          onValueChange={(val) => {
            onChange({ date, startTime: val, endTime })
          }}
        >
          <SelectTrigger aria-label={lang === 'tr' ? 'En erken çıkış' : 'Earliest departure'} className="h-9 px-2 text-xs">
            <Clock className="size-3 text-muted-foreground shrink-0" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIME_OPTIONS.map((slot) => (
              <SelectItem key={`s-${slot}`} value={slot}>
                {slot}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <ArrowRight className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />

        <Select
          value={endTime}
          onValueChange={(val) => {
            onChange({ date, startTime, endTime: val })
          }}
        >
          <SelectTrigger aria-label={lang === 'tr' ? 'En geç çıkış' : 'Latest departure'} className="h-9 px-2 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIME_OPTIONS.map((slot) => (
              <SelectItem key={`e-${slot}`} value={slot}>
                {slot}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Ultra-compact 1-tap time window chips */}
      <div className="flex items-center gap-1.5">
        {(
          [
            ['now', t.now1h],
            ['morning', t.morning],
            ['evening', t.evening],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => applyPreset(key)}
            className={cn(
              'rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground cursor-pointer tabular-nums',
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
