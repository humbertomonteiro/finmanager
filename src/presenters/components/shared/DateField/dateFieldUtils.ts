import {
  addDaysCivil,
  formatCivilDate,
  isCivilDate,
} from "../../../../domain/civilDate";

export interface DateFieldValidation {
  valid: boolean;
  civilDate: string;
  error: string | null;
  complete: boolean;
}

export interface DateFieldValidationOptions {
  required?: boolean;
  min?: string;
  max?: string;
}

export interface CalendarDay {
  civilDate: string;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  disabled: boolean;
}

const MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

export function onlyDateDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 8);
}

/**
 * Máscara progressiva dd/mm/aaaa. Também aceita colar uma data ISO
 * (aaaa-mm-dd), convertendo-a para a ordem brasileira.
 */
export function maskBrazilianDate(value: string): string {
  const iso = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;

  const digits = onlyDateDigits(value);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parseBrazilianDate(value: string): string | null {
  const digits = onlyDateDigits(value);
  if (digits.length !== 8) return null;
  const day = digits.slice(0, 2);
  const month = digits.slice(2, 4);
  const year = digits.slice(4, 8);
  const candidate = `${year}-${month}-${day}`;
  return isCivilDate(candidate) ? candidate : null;
}

export function validateBrazilianDate(
  value: string,
  options: DateFieldValidationOptions = {}
): DateFieldValidation {
  const digits = onlyDateDigits(value);
  const complete = digits.length === 8;

  if (!value.trim()) {
    return options.required
      ? {
          valid: false,
          civilDate: "",
          error: "Informe a data no formato dd/mm/aaaa.",
          complete: false,
        }
      : { valid: true, civilDate: "", error: null, complete: false };
  }

  if (!complete) {
    return {
      valid: false,
      civilDate: "",
      error: "Complete a data no formato dd/mm/aaaa.",
      complete: false,
    };
  }

  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const year = Number(digits.slice(4, 8));

  if (month < 1 || month > 12) {
    return {
      valid: false,
      civilDate: "",
      error: "Mês inválido. Use um mês de 01 a 12.",
      complete: true,
    };
  }

  if (day < 1 || day > daysInMonth(year, month)) {
    return {
      valid: false,
      civilDate: "",
      error: `Dia inválido para ${MONTH_NAMES[month - 1]} de ${year}.`,
      complete: true,
    };
  }

  const civilDate = parseBrazilianDate(value);
  if (!civilDate) {
    return {
      valid: false,
      civilDate: "",
      error: "Digite uma data válida no formato dd/mm/aaaa.",
      complete: true,
    };
  }

  if (options.min && isCivilDate(options.min) && civilDate < options.min) {
    return {
      valid: false,
      civilDate: "",
      error: `A data não pode ser antes de ${formatCivilDate(options.min)}.`,
      complete: true,
    };
  }

  if (options.max && isCivilDate(options.max) && civilDate > options.max) {
    return {
      valid: false,
      civilDate: "",
      error: `A data não pode ser depois de ${formatCivilDate(options.max)}.`,
      complete: true,
    };
  }

  return { valid: true, civilDate, error: null, complete: true };
}

export function monthKeyFromCivil(civilDate: string): string {
  return civilDate.slice(0, 7);
}

export function addMonthsToMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function calendarMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  const label = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1, 12)));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function fullCivilDateLabel(civilDate: string): string {
  const [year, month, day] = civilDate.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function initialCalendarMonth(options: {
  value?: string;
  min?: string;
  max?: string;
  today: string;
}): string {
  if (options.value && isCivilDate(options.value)) {
    return monthKeyFromCivil(options.value);
  }
  if (options.min && isCivilDate(options.min) && options.today < options.min) {
    return monthKeyFromCivil(options.min);
  }
  if (options.max && isCivilDate(options.max) && options.today > options.max) {
    return monthKeyFromCivil(options.max);
  }
  return monthKeyFromCivil(options.today);
}

export function buildCalendarDays(
  monthKey: string,
  options: {
    selected?: string;
    min?: string;
    max?: string;
    today: string;
  }
): CalendarDay[] {
  const [year, month] = monthKey.split("-").map(Number);
  const firstDay = `${monthKey}-01`;
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1, 12)).getUTCDay();
  const gridStart = addDaysCivil(firstDay, -firstWeekday);

  return Array.from({ length: 42 }, (_, index) => {
    const civilDate = addDaysCivil(gridStart, index);
    const disabled =
      (options.min && isCivilDate(options.min) && civilDate < options.min) ||
      (options.max && isCivilDate(options.max) && civilDate > options.max) ||
      false;

    return {
      civilDate,
      day: Number(civilDate.slice(8, 10)),
      inCurrentMonth: monthKeyFromCivil(civilDate) === monthKey,
      isToday: civilDate === options.today,
      isSelected: civilDate === options.selected,
      disabled,
    };
  });
}

export function canNavigateCalendarMonth(
  monthKey: string,
  delta: -1 | 1,
  options: { min?: string; max?: string }
): boolean {
  const targetMonth = addMonthsToMonthKey(monthKey, delta);
  if (delta < 0 && options.min && isCivilDate(options.min)) {
    const [year, month] = targetMonth.split("-").map(Number);
    const lastDay = `${targetMonth}-${String(daysInMonth(year, month)).padStart(2, "0")}`;
    return lastDay >= options.min;
  }
  if (delta > 0 && options.max && isCivilDate(options.max)) {
    return `${targetMonth}-01` <= options.max;
  }
  return true;
}
