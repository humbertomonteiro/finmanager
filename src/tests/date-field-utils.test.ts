import { describe, expect, it } from "vitest";
import {
  addMonthsToMonthKey,
  buildCalendarDays,
  calendarMonthLabel,
  canNavigateCalendarMonth,
  initialCalendarMonth,
  maskBrazilianDate,
  parseBrazilianDate,
  validateBrazilianDate,
} from "../presenters/components/shared/DateField/dateFieldUtils";

describe("máscara e conversão de datas brasileiras", () => {
  it("formata progressivamente enquanto digita", () => {
    expect(maskBrazilianDate("1")).toBe("1");
    expect(maskBrazilianDate("18")).toBe("18");
    expect(maskBrazilianDate("181")).toBe("18/1");
    expect(maskBrazilianDate("1812")).toBe("18/12");
    expect(maskBrazilianDate("18122026")).toBe("18/12/2026");
    expect(maskBrazilianDate("18/12/2026")).toBe("18/12/2026");
  });

  it("aceita colar uma data ISO e converte para dd/mm/aaaa", () => {
    expect(maskBrazilianDate("2026-12-18")).toBe("18/12/2026");
  });

  it("converte dd/mm/aaaa para a data civil interna", () => {
    expect(parseBrazilianDate("18/12/2026")).toBe("2026-12-18");
    expect(parseBrazilianDate("29/02/2024")).toBe("2024-02-29");
  });

  it("recusa datas inexistentes, incluindo 29/02 em ano não bissexto", () => {
    expect(parseBrazilianDate("31/02/2026")).toBeNull();
    expect(parseBrazilianDate("29/02/2026")).toBeNull();
    expect(validateBrazilianDate("31/02/2026")).toMatchObject({
      valid: false,
      error: "Dia inválido para fevereiro de 2026.",
    });
    expect(validateBrazilianDate("29/02/2024")).toMatchObject({
      valid: true,
      civilDate: "2024-02-29",
    });
  });

  it("distingue campo vazio, digitação parcial e mês inválido", () => {
    expect(validateBrazilianDate("", { required: true })).toMatchObject({
      valid: false,
      error: "Informe a data no formato dd/mm/aaaa.",
    });
    expect(validateBrazilianDate("")).toMatchObject({
      valid: true,
      civilDate: "",
    });
    expect(validateBrazilianDate("18/12")).toMatchObject({
      valid: false,
      error: "Complete a data no formato dd/mm/aaaa.",
    });
    expect(validateBrazilianDate("18/13/2026")).toMatchObject({
      valid: false,
      error: "Mês inválido. Use um mês de 01 a 12.",
    });
  });

  it("respeita limites mínimo e máximo com mensagens em dd/mm/aaaa", () => {
    expect(
      validateBrazilianDate("19/12/2026", { min: "2026-12-20" })
    ).toMatchObject({
      valid: false,
      error: "A data não pode ser antes de 20/12/2026.",
    });
    expect(
      validateBrazilianDate("19/12/2026", { max: "2026-12-18" })
    ).toMatchObject({
      valid: false,
      error: "A data não pode ser depois de 18/12/2026.",
    });
    expect(
      validateBrazilianDate("18/12/2026", {
        min: "2026-12-18",
        max: "2026-12-18",
      })
    ).toMatchObject({ valid: true, civilDate: "2026-12-18" });
  });
});

describe("grade do calendário", () => {
  it("monta seis semanas começando no domingo anterior ao mês", () => {
    const days = buildCalendarDays("2026-12", {
      selected: "2026-12-18",
      today: "2026-12-18",
    });

    expect(days).toHaveLength(42);
    expect(days[0]).toMatchObject({
      civilDate: "2026-11-29",
      inCurrentMonth: false,
    });
    expect(days.find((day) => day.civilDate === "2026-12-18")).toMatchObject({
      inCurrentMonth: true,
      isSelected: true,
      isToday: true,
      disabled: false,
    });
    expect(days[41].civilDate).toBe("2027-01-09");
  });

  it("desabilita dias fora dos limites e controla a navegação", () => {
    const days = buildCalendarDays("2026-12", {
      min: "2026-12-10",
      max: "2026-12-20",
      today: "2026-12-18",
    });

    expect(days.find((day) => day.civilDate === "2026-12-09")?.disabled).toBe(true);
    expect(days.find((day) => day.civilDate === "2026-12-10")?.disabled).toBe(false);
    expect(days.find((day) => day.civilDate === "2026-12-21")?.disabled).toBe(true);
    expect(canNavigateCalendarMonth("2026-12", -1, { min: "2026-12-10" })).toBe(false);
    expect(canNavigateCalendarMonth("2026-12", 1, { max: "2026-12-20" })).toBe(false);
    expect(canNavigateCalendarMonth("2026-12", 1, { max: "2027-01-01" })).toBe(true);
  });

  it("escolhe o mês inicial a partir do valor ou dos limites", () => {
    expect(
      initialCalendarMonth({ value: "2027-03-05", today: "2026-12-18" })
    ).toBe("2027-03");
    expect(
      initialCalendarMonth({ min: "2027-01-10", today: "2026-12-18" })
    ).toBe("2027-01");
    expect(
      initialCalendarMonth({ max: "2026-11-20", today: "2026-12-18" })
    ).toBe("2026-11");
  });

  it("navega entre meses e rotula em português", () => {
    expect(addMonthsToMonthKey("2026-12", 1)).toBe("2027-01");
    expect(addMonthsToMonthKey("2027-01", -1)).toBe("2026-12");
    expect(calendarMonthLabel("2026-12")).toMatch(/dezembro de 2026/i);
  });
});
