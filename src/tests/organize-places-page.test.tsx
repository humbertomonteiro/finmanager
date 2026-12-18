import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Os contextos importam a config do Firebase; o teste usa só os
// contextos, então basta um mock leve da config (sem .env local).
vi.mock("../infrastructure/config/firebaseConfig", () => ({
  auth: {},
  db: {},
}));

import { OrganizePlacesPage } from "../presenters/components/sections/places/OrganizePlacesPage";
import { TransactionContext } from "../presenters/contexts/TransactionContext";
import { OrderContext } from "../presenters/contexts/OrderContext";
import { MoneyPlacesContext } from "../presenters/contexts/MoneyPlacesContext";
import { SettingsContext } from "../presenters/contexts/SettingsContext";
import { Transaction } from "../domain/entities/Transaction";
import {
  DEFAULT_SHOP_SETTINGS,
  type ShopSettings,
} from "../domain/entities/ShopSettings";
import type { PlaceAssignment } from "../domain/services/organizePlaces";

const item = (valueCents: number) => [
  {
    productId: "p1",
    name: "Caderno",
    quantity: 1,
    unitPriceCents: valueCents,
    unitCostCents: 0,
  },
];

function makeTransactions() {
  return [
    new Transaction({
      id: "v-pix",
      type: "sale",
      valueCents: 5000,
      date: "2026-11-10",
      paymentMethod: "nao_informado",
      description: "Cliente pagou no pix",
      items: item(5000),
    }),
    new Transaction({
      id: "v-pix2",
      type: "sale",
      valueCents: 7000,
      date: "2026-11-11",
      paymentMethod: "nao_informado",
      description: "Recebido por transferência",
      items: item(7000),
    }),
    new Transaction({
      id: "v-sem",
      type: "sale",
      valueCents: 2000,
      date: "2026-11-12",
      paymentMethod: "nao_informado",
      description: "Venda da tarde",
      items: item(2000),
    }),
    new Transaction({
      id: "v-ok",
      type: "sale",
      valueCents: 10000,
      date: "2026-11-13",
      paymentMethod: "pix",
      description: "Venda balcão",
      items: item(10000),
    }),
  ];
}

function renderPage(transactions: Transaction[]) {
  const assignPlaces = vi.fn<(assignments: PlaceAssignment[]) => Promise<void>>(
    async () => undefined
  );
  const restorePlaces = vi.fn<(assignments: PlaceAssignment[]) => Promise<void>>(
    async () => undefined
  );
  const saveSettings = vi.fn(async (s: ShopSettings) => s);
  render(
    <SettingsContext.Provider
      value={{
        settings: DEFAULT_SHOP_SETTINGS,
        settingsLoaded: true,
        fetchSettings: vi.fn(async () => undefined),
        saveSettings,
      }}
    >
      <TransactionContext.Provider
        value={
          {
            transactions,
            creditPayments: [],
            fiadoCharges: [],
          } as never
        }
      >
        <OrderContext.Provider
          value={{ orders: [], orderPayments: [] } as never}
        >
          <MoneyPlacesContext.Provider
            value={
              {
                moneyTransfers: [],
                assignPlaces,
                restorePlaces,
              } as never
            }
          >
            <OrganizePlacesPage handleActiveView={vi.fn()} />
          </MoneyPlacesContext.Provider>
        </OrderContext.Provider>
      </TransactionContext.Provider>
    </SettingsContext.Provider>
  );
  return { assignPlaces, restorePlaces, saveSettings };
}

describe("OrganizePlacesPage", () => {
  it("mostra progresso, grupo sugerido e revisão um por um", () => {
    renderPage(makeTransactions());
    expect(screen.getByText(/1 de 4/)).toBeInTheDocument();
    expect(screen.getByText(/Faltam 3/)).toBeInTheDocument();
    expect(
      screen.getByText(/Descrição menciona “pix”/)
    ).toBeInTheDocument();
    expect(screen.getByText("Sugerido")).toBeInTheDocument();
    // "Um por um": a venda sem pista aparece para revisão individual.
    expect(screen.getByText("Venda da tarde")).toBeInTheDocument();
  });

  it("aplica o grupo em lote, guarda a regra e oferece Desfazer", async () => {
    const { assignPlaces, restorePlaces, saveSettings } = renderPage(
      makeTransactions()
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /Colocar em Conta: Descrição menciona “pix”/,
      })
    );

    await waitFor(() => expect(assignPlaces).toHaveBeenCalledTimes(1));
    const assignments = assignPlaces.mock.calls[0][0];
    expect(assignments.map((a) => a.id).sort()).toEqual(["v-pix", "v-pix2"]);
    expect(assignments.every((a) => a.place === "conta")).toBe(true);

    await waitFor(() =>
      expect(saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          placeRules: [{ keyword: "pix", place: "conta" }],
        })
      )
    );

    const undoButton = await screen.findByRole("button", { name: "Desfazer" });
    fireEvent.click(undoButton);
    await waitFor(() => expect(restorePlaces).toHaveBeenCalledTimes(1));
    expect(restorePlaces.mock.calls[0][0]).toEqual(assignments);
  });

  it("organiza um lançamento por vez pelos botões da linha", async () => {
    const { assignPlaces } = renderPage(makeTransactions());
    fireEvent.click(
      screen.getByRole("button", { name: /Colocar em Gaveta: Venda da tarde/ })
    );
    await waitFor(() => expect(assignPlaces).toHaveBeenCalledTimes(1));
    expect(assignPlaces.mock.calls[0][0]).toEqual([
      expect.objectContaining({ id: "v-sem", place: "gaveta" }),
    ]);
  });

  it("mostra 'Tudo organizado' com os saldos quando não falta nada", () => {
    const transactions = [
      new Transaction({
        id: "v-ok",
        type: "sale",
        valueCents: 10000,
        date: "2026-11-13",
        paymentMethod: "pix",
        description: "Venda balcão",
        items: item(10000),
      }),
    ];
    renderPage(transactions);
    expect(screen.getByText("Tudo organizado")).toBeInTheDocument();
    expect(screen.getByText(/Conta \(Pix que já caiu\)/)).toBeInTheDocument();
    expect(screen.getByText("Saldo em caixa (total)")).toBeInTheDocument();
  });
});
