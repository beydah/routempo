'use client'

import * as React from 'react'
import { DayPicker } from 'react-day-picker'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export type CalendarProps = React.ComponentProps<typeof DayPicker>

export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn('p-1.5 select-none', className)}
      classNames={{
        months: 'relative flex flex-col gap-3',
        month: 'flex flex-col gap-2',
        month_caption: 'flex items-center justify-center h-8 px-8 relative',
        caption_label: 'text-sm font-semibold capitalize text-foreground',
        nav: 'flex items-center justify-between absolute inset-x-0 top-0 h-8 pointer-events-none',
        button_previous:
          'pointer-events-auto inline-flex items-center justify-center size-7 rounded-md border border-border bg-card text-foreground hover:bg-muted cursor-pointer transition-colors',
        button_next:
          'pointer-events-auto inline-flex items-center justify-center size-7 rounded-md border border-border bg-card text-foreground hover:bg-muted cursor-pointer transition-colors',
        month_grid: 'w-full border-collapse',
        weekdays: 'grid grid-cols-7 mb-1',
        weekday: 'text-center text-[11px] font-medium text-muted-foreground py-1',
        week: 'grid grid-cols-7 mt-0.5',
        day: 'p-0 text-center',
        day_button:
          'inline-flex items-center justify-center size-8 rounded-lg text-xs font-medium text-foreground hover:bg-muted cursor-pointer transition-colors aria-selected:bg-primary aria-selected:text-primary-foreground aria-selected:hover:bg-primary/90',
        today: '[&>button]:ring-1 [&>button]:ring-primary/50 [&>button]:font-bold',
        outside: '[&>button]:text-muted-foreground/50',
        disabled: '[&>button]:opacity-30 [&>button]:pointer-events-none',
        selected: '[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:font-semibold',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === 'left' ? (
            <ChevronLeft className="size-4" />
          ) : (
            <ChevronRight className="size-4" />
          ),
      }}
      {...props}
    />
  )
}
