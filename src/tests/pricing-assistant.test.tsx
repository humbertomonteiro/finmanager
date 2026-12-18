// src/tests/pricing-assistant.test.tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// O contexto de configurações importa a config do Firebase; o teste usa
// só o contexto, então basta um mock leve da config (sem .env local).
vi.mock("../infrastructure/config/firebaseConfig", () => ({
  auth: {},
  db: {},
}));

import { PricingAssistant } from "../presenters/components/sections/pricing/PricingAssistant";
import { SettingsContext } from "../presenters/contexts/SettingsContext";
import {
  DEFAULT_SHOP_SETTINGS,
  type ShopSettings,
} from "../domain/entities/ShopSettings";

function renderAssistant(
  props: Partial<React.ComponentProps<typeof PricingAssistant>> = {},
  settings: ShopSettings = DEFAULT_SHOP_SETTINGS
) {
  const onApplyPrice = vi.fn();
  render(
    <SettingsContext.Provider
      value={{
        settings,
        settingsLoaded: true,
        fetchSettings: vi.fn(async () => undefined),
        saveSettings: vi.fn(async (s: ShopSettings) => s),
      }}
    >
      <PricingAssistant
        baseCostCents={1000}
        currentPriceCents={0}
        onApplyPrice={onApplyPrice}
        {...props}
      />
    </SettingsContext.Provider>
  );
  return { onApplyPrice };
}

describe("PricingAssistant", () => {
  it("sugere R$ 14,29 para custo de R$ 10 com margem padrão de 30%", () => {
    renderAssistant();
    expect(screen.getAllByText(/14,29/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/sobram/).length).toBeGreaterThan(0);
  });

  it("aplica o preço sugerido ao tocar em 'Usar este preço'", () => {
    const { onApplyPrice } = renderAssistant();
    fireEvent.click(screen.getByText("Usar este preço"));
    expect(onApplyPrice).toHaveBeenCalledWith(1429);
  });

  it("chip de R$ 50 muda a sugestão para o dobro do custo", () => {
    renderAssistant();
    fireEvent.click(screen.getByText("R$ 50"));
    expect(screen.getAllByText(/20,00/).length).toBeGreaterThan(0);
  });

  it("avisa quando o preço digitado está abaixo do custo", () => {
    renderAssistant({ currentPriceCents: 900 });
    expect(screen.getByText(/abaixo do custo/)).toBeTruthy();
  });

  it("avisa quando o preço está abaixo da margem desejada", () => {
    renderAssistant({ currentPriceCents: 1100 }); // markup de 10% → margem 9,1%
    expect(screen.getByText(/abaixo dos 30,0%/)).toBeTruthy();
  });

  it("reconhece margem boa", () => {
    renderAssistant({ currentPriceCents: 1500 });
    expect(screen.getByText(/margem boa/)).toBeTruthy();
  });

  it("mostra o cenário cartão com a taxa configurada", () => {
    renderAssistant(
      {},
      { ...DEFAULT_SHOP_SETTINGS, cardFeePercentage: 4 }
    );
    expect(screen.getAllByText(/15,16/).length).toBeGreaterThan(0);
  });

  it("sem custo, não renderiza nada", () => {
    const { container } = render(
      <PricingAssistant baseCostCents={0} currentPriceCents={0} onApplyPrice={vi.fn()} />
    );
    expect(container.textContent).toBe("");
  });
});
