'use client';
import * as React from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Menu, MenuTrigger, MenuContent, MenuRadioGroup, MenuRadioItem } from './index';

export function Select({
  id,
  value,
  onValueChange,
  options: supplied,
  children,
  placeholder = '–',
  disabled,
  label,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options?: { value: string; label: React.ReactNode; icon?: React.ReactNode }[];
  children?: React.ReactNode;
  placeholder?: string;
  disabled?: boolean;
  label?: string;
}) {
  const options =
    supplied ??
    React.Children.toArray(children).flatMap((child) =>
      React.isValidElement<{ value: string | number; children: React.ReactNode }>(child)
        ? [{ value: String(child.props.value), label: child.props.children, icon: undefined }]
        : [],
    );
  const selected = options.find((option) => option.value === value);
  return (
    <Menu>
      <MenuTrigger
        id={id}
        type="button"
        className="field-select"
        disabled={disabled}
        aria-label={label}
      >
        <span>
          {selected?.icon}
          {selected?.label ?? placeholder}
        </span>
        <span aria-hidden="true" className="select-chevron">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            focusable="false"
          >
            <path d="m4 6 4 4 4-4" />
          </svg>
        </span>
      </MenuTrigger>
      <MenuContent className="select-options" align="start">
        <MenuRadioGroup value={value} onValueChange={onValueChange}>
          {options.map((option) => (
            <MenuRadioItem key={option.value} value={option.value}>
              {option.icon}
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

export function MultiSelect({
  id,
  label,
  value,
  onValueChange,
  options,
  placeholder,
  searchLabel,
  emptyLabel,
  clearLabel,
  max = 8,
  disabled,
}: {
  id?: string;
  label: string;
  value: string[];
  onValueChange: (value: string[]) => void;
  options: { value: string; label: string; icon?: React.ReactNode }[];
  placeholder: string;
  searchLabel: string;
  emptyLabel: string;
  clearLabel: string;
  max?: number;
  disabled?: boolean;
}) {
  const [query, setQuery] = React.useState('');
  const [selection, setSelection] = React.useState(value);
  const serialized = value.join(',');
  React.useEffect(() => setSelection(serialized ? serialized.split(',') : []), [serialized]);
  const choose = (next: string[]) => {
    setSelection(next);
    onValueChange(next);
  };
  const selected = options.filter((option) => selection.includes(option.value));
  const matches = options.filter((option) =>
    option.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  return (
    <Popover.Root modal onOpenChange={() => setQuery('')}>
      <Popover.Trigger
        id={id}
        type="button"
        className="field-select multi-select-trigger"
        disabled={disabled}
      >
        <span>
          {selected[0]?.label ?? placeholder}
          {selection.length > 1 && <small>+{selection.length - 1}</small>}
        </span>
        <span className="select-chevron" aria-hidden="true">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            focusable="false"
          >
            <path d="m4 6 4 4 4-4" />
          </svg>
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="multi-select-panel"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label={label}
        >
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={searchLabel}
            aria-label={searchLabel}
            autoComplete="off"
          />
          <div className="multi-select-options" role="group" aria-label={label}>
            {matches.map((option) => (
              <label key={option.value} className="multi-select-option">
                <input
                  type="checkbox"
                  checked={selection.includes(option.value)}
                  disabled={!selection.includes(option.value) && selection.length >= max}
                  onChange={() =>
                    choose(
                      selection.includes(option.value)
                        ? selection.filter((item) => item !== option.value)
                        : [...selection, option.value],
                    )
                  }
                />
                {option.icon}
                <span>{option.label}</span>
              </label>
            ))}
            {!matches.length && <p className="muted small">{emptyLabel}</p>}
          </div>
          {selection.length > 0 && (
            <button type="button" className="multi-select-clear" onClick={() => choose([])}>
              {clearLabel} <span>{selection.length}</span>
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const iso = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
const parse = (value: string) => new Date(value + 'T12:00:00');
const calendarIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="1.6" />
    <path d="M7 3v4m10-4v4M3 11h18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
type MonthLabels = { previous: string; next: string; month: string; year: string };

/** Monday-first month grid with roving focus, shared by the date and date-time pickers. */
function MonthCalendar({
  value,
  min,
  max,
  locale,
  labels,
  onPick,
  gridRef,
}: {
  value: string;
  min?: string;
  max?: string;
  locale: string;
  labels: MonthLabels;
  onPick: (date: string) => void;
  gridRef: React.RefObject<HTMLDivElement | null>;
}) {
  const today = iso(new Date());
  const initial = value || (max && today > max ? max : min && today < min ? min : today);
  const [month, setMonth] = React.useState(() => parse(initial));
  const [focused, setFocused] = React.useState(initial);
  // Follow a value that changes while open (e.g. via "today").
  const [seen, setSeen] = React.useState(value);
  if (seen !== value) {
    setSeen(value);
    if (value) {
      setMonth(parse(value));
      setFocused(value);
    }
  }
  const valid = (date: string) => (!min || date >= min) && (!max || date <= max);
  const start = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(day.getDate() + index);
    return day;
  });
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(2026, 0, 5 + index)),
  );
  const months = Array.from({ length: 12 }, (_, index) => ({
    value: String(index),
    label: new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(2026, index, 1)),
  }));
  const firstYear = min ? Number(min.slice(0, 4)) : 1900;
  const lastYear = max ? Number(max.slice(0, 4)) : new Date().getFullYear() + 10;
  const move = (delta: number) =>
    setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1, 12));
  function focusDay(next: Date) {
    const date = iso(next);
    if (!valid(date)) return;
    setFocused(date);
    setMonth(next);
    requestAnimationFrame(() =>
      gridRef.current?.querySelector<HTMLButtonElement>('[data-day="' + date + '"]')?.focus(),
    );
  }
  return (
    <div className="calendar-month">
      <div className="calendar-heading">
        <button
          type="button"
          className="icon-button"
          aria-label={labels.previous}
          disabled={!!min && iso(new Date(month.getFullYear(), month.getMonth(), 0, 12)) < min}
          onClick={() => move(-1)}
        >
          ‹
        </button>
        <Select
          label={labels.month}
          value={String(month.getMonth())}
          onValueChange={(next) => setMonth(new Date(month.getFullYear(), Number(next), 1, 12))}
          options={months}
        />
        <Select
          label={labels.year}
          value={String(month.getFullYear())}
          onValueChange={(next) => setMonth(new Date(Number(next), month.getMonth(), 1, 12))}
          options={Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, i) => ({
            value: String(firstYear + i),
            label: String(firstYear + i),
          })).reverse()}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={labels.next}
          disabled={!!max && iso(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12)) > max}
          onClick={() => move(1)}
        >
          ›
        </button>
      </div>
      <div
        className="calendar-grid"
        role="grid"
        aria-label={new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(
          month,
        )}
        ref={gridRef}
      >
        <div role="row" className="calendar-week">
          {weekdays.map((day) => (
            <span role="columnheader" key={day}>
              {day}
            </span>
          ))}
        </div>
        {Array.from({ length: 6 }, (_, week) => (
          <div role="row" className="calendar-week" key={week}>
            {days.slice(week * 7, week * 7 + 7).map((day) => {
              const date = iso(day);
              return (
                <span role="gridcell" key={date} aria-selected={date === value}>
                  <button
                    type="button"
                    data-day={date}
                    className={
                      'calendar-day' + (day.getMonth() !== month.getMonth() ? ' is-outside' : '')
                    }
                    aria-label={new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(day)}
                    aria-current={date === today ? 'date' : undefined}
                    tabIndex={
                      date === focused ||
                      (!days.some((item) => iso(item) === focused) &&
                        day.getDate() === 1 &&
                        day.getMonth() === month.getMonth())
                        ? 0
                        : -1
                    }
                    disabled={!valid(date)}
                    onClick={() => {
                      setFocused(date);
                      onPick(date);
                    }}
                    onKeyDown={(event) => {
                      const next = new Date(day);
                      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
                        event.key
                      ];
                      if (delta !== undefined) next.setDate(next.getDate() + delta);
                      else if (event.key === 'Home')
                        next.setDate(next.getDate() - ((next.getDay() + 6) % 7));
                      else if (event.key === 'End')
                        next.setDate(next.getDate() + 6 - ((next.getDay() + 6) % 7));
                      else if (event.key === 'PageUp' || event.key === 'PageDown')
                        next.setMonth(next.getMonth() + (event.key === 'PageUp' ? -1 : 1));
                      else return;
                      event.preventDefault();
                      focusDay(next);
                    }}
                  >
                    {day.getDate()}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

const focusGrid = (grid: React.RefObject<HTMLDivElement | null>) =>
  requestAnimationFrame(() =>
    grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus(),
  );

/** Local dates, Monday-first calendar, roving focus and optional direct keyboard entry. */
export function DatePicker({
  id,
  value,
  onValueChange,
  min,
  max,
  locale = 'de-DE',
  labels,
  defaultOpen = false,
  ariaLabel,
}: {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  min?: string;
  max?: string;
  locale?: string;
  defaultOpen?: boolean;
  ariaLabel?: string;
  labels: MonthLabels & { placeholder: string; today: string; clear: string; input: string };
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [text, setText] = React.useState(value);
  const grid = React.useRef<HTMLDivElement>(null);
  const valid = (date: string) => (!min || date >= min) && (!max || date <= max);
  const pick = (date: string) => {
    if (valid(date)) {
      onValueChange(date);
      setOpen(false);
    }
  };
  return (
    <Popover.Root
      modal
      open={open}
      onOpenChange={(next) => {
        if (next) setText(value);
        setOpen(next);
      }}
    >
      <Popover.Trigger
        id={id}
        className={'field-select date-trigger' + (!value ? ' is-empty' : '')}
        type="button"
        aria-label={ariaLabel}
      >
        <span>
          {value
            ? new Intl.DateTimeFormat(locale, {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              }).format(parse(value))
            : labels.placeholder}
        </span>
        {calendarIcon}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="calendar-popover"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            focusGrid(grid);
          }}
        >
          <MonthCalendar
            value={value}
            min={min}
            max={max}
            locale={locale}
            labels={labels}
            onPick={pick}
            gridRef={grid}
          />
          <input
            className="calendar-input"
            type="text"
            inputMode="numeric"
            placeholder="YYYY-MM-DD"
            value={text}
            aria-label={labels.input}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (
                /^\d{4}-\d{2}-\d{2}$/.test(text) &&
                !Number.isNaN(parse(text).getTime()) &&
                iso(parse(text)) === text
              )
                pick(text);
            }}
          />
          <div className="calendar-footer">
            <button
              type="button"
              disabled={!valid(iso(new Date()))}
              onClick={() => pick(iso(new Date()))}
            >
              {labels.today}
            </button>
            <button
              type="button"
              onClick={() => {
                onValueChange('');
                setOpen(false);
              }}
            >
              {labels.clear}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const pad = (value: number) => String(value).padStart(2, '0');
/** Keeps the form's `required` check without a visible native field. */
const hiddenRequired: React.CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  width: 1,
  height: 1,
  minHeight: 0,
  padding: 0,
  border: 0,
  opacity: 0,
  pointerEvents: 'none',
};
/**
 * Local date and time in the `YYYY-MM-DDTHH:mm` format of `datetime-local`: a month grid next to
 * a scrollable list of times. Picking a day keeps the time, picking a time closes the picker.
 */
export function DateTimePicker({
  id,
  value,
  onValueChange,
  min,
  locale = 'de-DE',
  labels,
  required = false,
  autoFocus = false,
  defaultOpen = false,
  ariaLabel,
  defaultTime = '20:00',
  step = 15,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Earliest moment, same format as the value. */
  min?: string;
  locale?: string;
  required?: boolean;
  autoFocus?: boolean;
  defaultOpen?: boolean;
  ariaLabel?: string;
  defaultTime?: string;
  /** Minutes between the offered times. */
  step?: number;
  labels: MonthLabels & { placeholder: string; today: string; done: string; time: string };
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const grid = React.useRef<HTMLDivElement>(null);
  const list = React.useRef<HTMLDivElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const date = value.slice(0, 10);
  const time = value.slice(11, 16);
  const minDate = min?.slice(0, 10);
  const minTime = min?.slice(11, 16) ?? '00:00';
  const slots = Array.from({ length: Math.ceil(1440 / step) }, (_, index) => {
    const minutes = index * step;
    return pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60);
  });
  if (time && !slots.includes(time)) slots.push(time);
  slots.sort();
  const allowed = (day: string, slot: string) => !minDate || day > minDate || slot >= minTime;
  /** Keeps the chosen time where possible, otherwise the first allowed one on that day. */
  const timeFor = (day: string, wanted: string) =>
    allowed(day, wanted) ? wanted : (slots.find((slot) => allowed(day, slot)) ?? minTime);
  const centre = () =>
    requestAnimationFrame(() => {
      const box = list.current;
      const target =
        box?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
        box?.querySelector<HTMLElement>('[data-time="' + (time || defaultTime) + '"]');
      if (!box || !target) return;
      // Vertical list beside the month, horizontal row on small screens.
      if (box.scrollWidth > box.clientWidth)
        box.scrollLeft = target.offsetLeft - box.clientWidth / 2 + target.clientWidth / 2;
      else box.scrollTop = target.offsetTop - box.clientHeight / 2 + target.clientHeight / 2;
    });
  const label = value
    ? new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(value))
    : labels.placeholder;
  const today = iso(new Date());
  const fallbackDay = minDate && minDate > today ? minDate : today;
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  return (
    <Popover.Root modal open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        ref={trigger}
        id={id}
        className={'field-select date-trigger datetime-trigger' + (!value ? ' is-empty' : '')}
        type="button"
        aria-label={ariaLabel ? ariaLabel + (value ? ': ' + label : '') : undefined}
        autoFocus={autoFocus}
      >
        <span>{label}</span>
        {calendarIcon}
      </Popover.Trigger>
      {required && (
        <input
          style={hiddenRequired}
          tabIndex={-1}
          aria-hidden="true"
          autoComplete="off"
          required
          value={value}
          onChange={() => undefined}
          onInvalid={(event) => {
            event.preventDefault();
            trigger.current?.focus();
            setOpen(true);
          }}
        />
      )}
      <Popover.Portal>
        <Popover.Content
          className="calendar-popover datetime-popover"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            focusGrid(grid);
            centre();
          }}
        >
          <div className="datetime-body">
            <MonthCalendar
              value={date}
              min={minDate}
              locale={locale}
              labels={labels}
              onPick={(day) => onValueChange(day + 'T' + timeFor(day, time || defaultTime))}
              gridRef={grid}
            />
            <div className="datetime-times">
              <span className="datetime-times-label">{labels.time}</span>
              <div className="datetime-slots" ref={list} role="group" aria-label={labels.time}>
                {slots.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    data-time={slot}
                    aria-pressed={slot === time}
                    disabled={!allowed(date || fallbackDay, slot)}
                    onClick={() => {
                      onValueChange((date || fallbackDay) + 'T' + slot);
                      setOpen(false);
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                      event.preventDefault();
                      // Skip times that are already over.
                      let sibling: Element | null = event.currentTarget;
                      do
                        sibling =
                          event.key === 'ArrowDown'
                            ? sibling.nextElementSibling
                            : sibling.previousElementSibling;
                      while (sibling instanceof HTMLButtonElement && sibling.disabled);
                      (sibling as HTMLButtonElement | null)?.focus();
                    }}
                  >
                    {clock.format(new Date('2026-01-01T' + slot))}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="calendar-footer">
            <button
              type="button"
              disabled={!!minDate && today < minDate}
              onClick={() => {
                onValueChange(today + 'T' + timeFor(today, time || defaultTime));
                centre();
              }}
            >
              {labels.today}
            </button>
            <button type="button" className="is-primary" onClick={() => setOpen(false)}>
              {labels.done}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
