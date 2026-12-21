'use client'

import * as React from 'react'
import { addDays, format, parseISO, startOfDay } from 'date-fns'
import { enUS, tr } from 'date-fns/locale'
import { ArrowRight, Calendar as CalendarIcon, Clock } from 'lucide-react'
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
import { istanbulDay } from '@/lib/routing/time'

export const TIME_SLOTS_15M: string[] = Array.from({ length: 96 }, (_, i) => {
  const h = String(Math.floor(i / 4)).padStart(2, '0')
  const m = String((i % 4) * 15).padStart(2, '0')
  return `${h}:${m}`
})

/** Generate arrive-by options strictly AFTER the selected departure window start (+15m .. +4h). */
export function buildArriveByOptions(startTime: string, endTime: string): string[] {
  const toMin = (s: string) => {
    const [h, m] = s.split(':').map(Number)
    return (h || 0) * 60 + (m || 0)
  }
  const sMin = toMin(startTime)
  let eMin = toMin(endTime)
  if (eMin < sMin) eMin += 1440
  const maxMin = Math.min(sMin + 300, Math.max(eMin + 150, sMin + 180))
  const out: string[] = []
  for (let m = sMin + 15; m <= maxMin; m += 15) {
    const wrapped = m % 1440
    const hh = String(Math.floor(wrapped / 60)).padStart(2, '0')
    const mm = String(wrapped % 60).padStart(2, '0')
    out.push(`${hh}:${mm}`)
  }
  return out
}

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

  return (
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
        <SelectTrigger
          aria-label={lang === 'tr' ? 'En erken çıkış' : 'Earliest departure'}
          className="h-9 px-2 text-xs"
        >
          <Clock className="size-3 text-muted-foreground shrink-0" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TIME_SLOTS_15M.map((slot) => (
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
        <SelectTrigger
          aria-label={lang === 'tr' ? 'En geç çıkış' : 'Latest departure'}
          className="h-9 px-2 text-xs"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TIME_SLOTS_15M.map((slot) => (
            <SelectItem key={`e-${slot}`} value={slot}>
              {slot}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
