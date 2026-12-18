import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { FaCalendarDays, FaChevronLeft, FaChevronRight } from "react-icons/fa6";
import {
  formatCivilDate,
  isCivilDate,
  todayCivilDate,
} from "../../../../domain/civilDate";
import {
  addMonthsToMonthKey,
  buildCalendarDays,
  calendarMonthLabel,
  canNavigateCalendarMonth,
  fullCivilDateLabel,
  initialCalendarMonth,
  maskBrazilianDate,
  validateBrazilianDate,
} from "./dateFieldUtils";
import styles from "./dateField.module.css";

export interface DateFieldProps {
  id: string;
  /** Data civil interna no formato AAAA-MM-DD (ou "" quando vazia). */
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  min?: string;
  max?: string;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  onValidityChange?: (valid: boolean) => void;
}

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export const DateField: React.FC<DateFieldProps> = ({
  id,
  value,
  onChange,
  required = false,
  min,
  max,
  disabled = false,
  placeholder = "dd/mm/aaaa",
  ariaLabel,
  className,
  onValidityChange,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const calendarButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef(value);

  const [text, setText] = useState(() =>
    isCivilDate(value) ? formatCivilDate(value) : ""
  );
  const [touched, setTouched] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() =>
    initialCalendarMonth({ value, min, max, today: todayCivilDate() })
  );

  const validation = useMemo(
    () => validateBrazilianDate(text, { required, min, max }),
    [max, min, required, text]
  );
  const showError = Boolean(
    validation.error && (touched || validation.complete)
  );
  const errorId = `${id}-error`;
  const today = todayCivilDate();
  const selectedCivil = validation.valid
    ? validation.civilDate
    : isCivilDate(value)
      ? value
      : "";

  const emit = useCallback(
    (nextValue: string) => {
      if (lastEmittedRef.current === nextValue) return;
      lastEmittedRef.current = nextValue;
      onChange(nextValue);
    },
    [onChange]
  );

  // Sincroniza mudanças externas (ex.: vencimento recalculado ao trocar a
  // data da venda) sem apagar um texto inválido que a pessoa está corrigindo.
  useEffect(() => {
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    setText(isCivilDate(value) ? formatCivilDate(value) : "");
    setTouched(false);
    if (isCivilDate(value)) {
      setViewMonth(
        initialCalendarMonth({ value, min, max, today: todayCivilDate() })
      );
    }
  }, [max, min, value]);

  useEffect(() => {
    inputRef.current?.setCustomValidity(validation.error ?? "");
    onValidityChange?.(validation.valid);
  }, [onValidityChange, validation.error, validation.valid]);

  const closeCalendar = useCallback((restoreFocus = true) => {
    setCalendarOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => calendarButtonRef.current?.focus());
    }
  }, []);

  useEffect(() => {
    if (!calendarOpen) return;

    const frame = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const preferred = selectedCivil
        ? dialog.querySelector<HTMLButtonElement>(
            `[data-civil-date="${selectedCivil}"]:not(:disabled)`
          )
        : null;
      const firstEnabledDay = dialog.querySelector<HTMLButtonElement>(
        "[data-calendar-day]:not(:disabled)"
      );
      (preferred ?? firstEnabledDay)?.focus();
    });

    return () => cancelAnimationFrame(frame);
    // O foco entra no calendário só na abertura; navegar entre meses não
    // deve tirar o foco do botão de navegação.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarOpen]);

  useEffect(() => {
    if (!calendarOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeCalendar();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [calendarOpen, closeCalendar]);

  const handleTextChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const masked = maskBrazilianDate(event.target.value);
    setText(masked);

    const nextValidation = validateBrazilianDate(masked, {
      required,
      min,
      max,
    });

    // Só datas válidas chegam ao formulário. Enquanto a digitação está
    // incompleta ou inválida, o valor anterior permanece no estado do pai
    // e a validade customizada impede o envio.
    if (nextValidation.valid) {
      emit(nextValidation.civilDate);
      if (nextValidation.civilDate) {
        setViewMonth(
          initialCalendarMonth({
            value: nextValidation.civilDate,
            min,
            max,
            today,
          })
        );
      }
    }
  };

  const handleBlur = () => {
    setTouched(true);
    if (validation.valid && validation.civilDate) {
      setText(formatCivilDate(validation.civilDate));
    }
  };

  const openCalendar = () => {
    if (disabled) return;
    setViewMonth(
      initialCalendarMonth({ value: selectedCivil, min, max, today })
    );
    setCalendarOpen(true);
  };

  const selectDate = (civilDate: string) => {
    setText(formatCivilDate(civilDate));
    setTouched(true);
    emit(civilDate);
    closeCalendar();
  };

  const clearDate = () => {
    setText("");
    setTouched(true);
    emit("");
    closeCalendar();
  };

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)"
      ) ?? []
    );
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const calendarDays = buildCalendarDays(viewMonth, {
    selected: selectedCivil,
    min,
    max,
    today,
  });
  const canGoPrevious = canNavigateCalendarMonth(viewMonth, -1, { min, max });
  const canGoNext = canNavigateCalendarMonth(viewMonth, 1, { min, max });
  const todayDisabled =
    (min && isCivilDate(min) && today < min) ||
    (max && isCivilDate(max) && today > max) ||
    false;

  const calendar = calendarOpen ? (
    <div
      className={styles.overlay}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeCalendar();
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Escolher data"
        onKeyDown={handleDialogKeyDown}
      >
        <div className={styles.header}>
          <button
            type="button"
            className={styles.navButton}
            aria-label="Mês anterior"
            disabled={!canGoPrevious}
            onClick={() =>
              setViewMonth((current) => addMonthsToMonthKey(current, -1))
            }
          >
            <FaChevronLeft aria-hidden="true" />
          </button>
          <div className={styles.monthLabel} aria-live="polite">
            {calendarMonthLabel(viewMonth)}
          </div>
          <button
            type="button"
            className={styles.navButton}
            aria-label="Próximo mês"
            disabled={!canGoNext}
            onClick={() =>
              setViewMonth((current) => addMonthsToMonthKey(current, 1))
            }
          >
            <FaChevronRight aria-hidden="true" />
          </button>
        </div>

        <div className={styles.weekdays} aria-hidden="true">
          {WEEKDAYS.map((weekday) => (
            <span key={weekday} className={styles.weekday}>
              {weekday}
            </span>
          ))}
        </div>

        <div className={styles.days} role="grid" aria-label={calendarMonthLabel(viewMonth)}>
          {calendarDays.map((day) => (
            <button
              key={day.civilDate}
              type="button"
              data-calendar-day=""
              data-civil-date={day.civilDate}
              className={[
                styles.day,
                day.inCurrentMonth ? "" : styles.outsideMonth,
                day.isToday ? styles.today : "",
                day.isSelected ? styles.selected : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-label={fullCivilDateLabel(day.civilDate)}
              aria-pressed={day.isSelected}
              aria-current={day.isToday ? "date" : undefined}
              disabled={day.disabled}
              onClick={() => selectDate(day.civilDate)}
            >
              {day.day}
            </button>
          ))}
        </div>

        <div className={styles.footer}>
          <button
            type="button"
            className={styles.footerButton}
            disabled={todayDisabled}
            onClick={() => selectDate(today)}
          >
            Hoje
          </button>
          {!required && (
            <button
              type="button"
              className={styles.footerButton}
              onClick={clearDate}
            >
              Limpar
            </button>
          )}
          <button
            type="button"
            className={`${styles.footerButton} ${styles.primaryFooterButton}`}
            onClick={() => closeCalendar()}
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div
      className={`${styles.root} ${showError ? styles.invalid : ""} ${className ?? ""}`.trim()}
    >
      <div className={styles.control}>
        <input
          ref={inputRef}
          id={id}
          name={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={10}
          placeholder={placeholder}
          value={text}
          required={required}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-invalid={showError || undefined}
          aria-describedby={showError ? errorId : undefined}
          className={styles.input}
          onChange={handleTextChange}
          onBlur={handleBlur}
        />
        <button
          ref={calendarButtonRef}
          type="button"
          className={styles.calendarButton}
          aria-label={
            selectedCivil
              ? `Abrir calendário. Data atual: ${formatCivilDate(selectedCivil)}`
              : "Abrir calendário"
          }
          aria-haspopup="dialog"
          aria-expanded={calendarOpen}
          disabled={disabled}
          onClick={openCalendar}
        >
          <FaCalendarDays className={styles.calendarIcon} aria-hidden="true" />
        </button>
      </div>
      {showError && (
        <p id={errorId} className={styles.error} role="alert">
          {validation.error}
        </p>
      )}
      {calendar && createPortal(calendar, document.body)}
    </div>
  );
};
