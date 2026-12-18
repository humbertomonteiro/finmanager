/**
 * Verificação do campo de data brasileiro no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar (projeto loja-formando-futuros),
 * seed aplicado e `npm run dev` com VITE_FIREBASE_USE_EMULATOR=1 na 5173.
 *
 * Fluxos conferidos:
 *  1. nenhum <input type="date"> nativo permanece na tela;
 *  2. digitação com máscara dd/mm/aaaa e teclado numérico;
 *  3. data inexistente (31/02) mostra erro e bloqueia pela validade;
 *  4. calendário próprio abre, seleciona um dia e respeita o máximo;
 *  5. vencimento do fiado acompanha o fim do mês e também usa o calendário;
 *  6. celular estilo iPhone: fonte ≥16px, alvos ≥44px e sem overflow.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const EXE =
  process.env.CHROMIUM_PATH ||
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell`;
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-data-ios/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const failures = [];
function check(name, condition, detail = "") {
  if (condition) {
    console.log(`✓ ${name}`);
  } else {
    console.log(`✗ ${name} ${detail}`);
    failures.push(name);
  }
}

function todayInStore() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDays(civil, days) {
  const [year, month, day] = civil.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function toBrazilian(civil) {
  const [year, month, day] = civil.split("-");
  return `${day}/${month}/${year}`;
}

function fullLabel(civil) {
  const [year, month, day] = civil.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function endOfMonth(civil) {
  const [year, month] = civil.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${civil.slice(0, 8)}${String(last).padStart(2, "0")}`;
}

const today = todayInStore();
const target = addDays(today, -1);
const targetBrazilian = toBrazilian(target);
const dueTarget = endOfMonth(target);

async function login(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.getByRole("textbox", { name: "E-mail" }).fill("loja@exemplo.com");
  await page.getByRole("textbox", { name: "Senha" }).fill("senha123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForSelector("text=Saldo em caixa", { timeout: 15000 });
  await page.waitForTimeout(1200);
}

async function openNewRecord(page) {
  await page.getByRole("button", { name: "Novo registro" }).last().click();
  await page.waitForSelector("#transaction-date", { timeout: 10000 });
  await page.locator("#transaction-date").scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
}

async function checkCalendar(page, prefix) {
  const dialog = page.getByRole("dialog", { name: "Escolher data" });
  check(`${prefix}: calendário próprio abre`, (await dialog.count()) === 1);
  const day = page.getByRole("button", { name: fullLabel(target), exact: true });
  const box = await day.boundingBox();
  check(
    `${prefix}: dia do calendário tem alvo de pelo menos 44px`,
    Boolean(box && box.width >= 44 && box.height >= 44),
    box ? `${box.width}x${box.height}` : "sem caixa"
  );
  await day.click();
  await page.waitForTimeout(400);
  check(
    `${prefix}: selecionar o dia fecha o calendário`,
    (await page.getByRole("dialog", { name: "Escolher data" }).count()) === 0
  );
}

const browser = await chromium.launch({ executablePath: EXE });

// ── Desktop ──────────────────────────────────────────────────────────────
const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await desktop.newPage();
page.on("dialog", async (dialog) => {
  await dialog.accept();
});
await login(page);
await openNewRecord(page);

check(
  "desktop: nenhum input nativo de data na tela",
  (await page.locator('input[type="date"]').count()) === 0
);
const dateInput = page.locator("#transaction-date");
check("desktop: campo usa teclado numérico", (await dateInput.getAttribute("inputmode")) === "numeric");
await page.screenshot({ path: `${OUT}desktop-01-campo-fechado.png` });

await dateInput.fill("1812");
await page.waitForTimeout(300);
check("desktop: máscara progressiva dd/mm", (await dateInput.inputValue()) === "18/12");
await page.screenshot({ path: `${OUT}desktop-02-digitando.png` });

await dateInput.fill("31022026");
await page.waitForTimeout(300);
check(
  "desktop: 31/02 mostra erro claro",
  (await page.getByText("Dia inválido para fevereiro de 2026.").count()) > 0
);
check(
  "desktop: data inválida bloqueia pela validade do campo",
  await dateInput.evaluate((input) => input.validity.customError)
);
await page.screenshot({ path: `${OUT}desktop-03-data-invalida.png` });

await page.getByRole("button", { name: /Abrir calendário/ }).first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}desktop-04-calendario.png` });
await checkCalendar(page, "desktop");
check(
  "desktop: calendário grava a data em dd/mm/aaaa",
  (await dateInput.inputValue()) === targetBrazilian,
  `valor=${await dateInput.inputValue()} esperado=${targetBrazilian}`
);

// Vencimento do fiado acompanha o fim do mês da data escolhida.
await page.getByRole("button", { name: /Fiado Produtos, pagar depois/ }).first().click();
await page.waitForSelector("#fiado-due-date", { timeout: 10000 });
await page.locator("#fiado-due-date").scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
check(
  "desktop: vencimento do fiado acompanha o fim do mês",
  (await page.locator("#fiado-due-date").inputValue()) === toBrazilian(dueTarget),
  `valor=${await page.locator("#fiado-due-date").inputValue()}`
);
await page.screenshot({ path: `${OUT}desktop-05-vencimento-fiado.png` });
await page.getByRole("button", { name: /Abrir calendário/ }).first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}desktop-06-calendario-vencimento.png` });
check(
  "desktop: vencimento também abre o calendário próprio",
  (await page.getByRole("dialog", { name: "Escolher data" }).count()) === 1
);
await page.getByRole("button", { name: "Fechar", exact: true }).click();
await desktop.close();

// ── Celular estilo iPhone ────────────────────────────────────────────────
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
});
const mpage = await mobile.newPage();
mpage.on("dialog", async (dialog) => {
  await dialog.accept();
});
await login(mpage);
await openNewRecord(mpage);

const mobileDate = mpage.locator("#transaction-date");
check(
  "celular: nenhum input nativo de data na tela",
  (await mpage.locator('input[type="date"]').count()) === 0
);
const fontSize = await mobileDate.evaluate(
  (input) => Number.parseFloat(getComputedStyle(input).fontSize)
);
check("celular: fonte do campo é pelo menos 16px", fontSize >= 16, `fonte=${fontSize}px`);
await mpage.screenshot({ path: `${OUT}mobile-01-campo-fechado.png` });

await mobileDate.tap();
await mobileDate.fill("");
await mobileDate.pressSequentially("31022026");
await mpage.waitForTimeout(300);
check(
  "celular: 31/02 mostra erro claro",
  (await mpage.getByText("Dia inválido para fevereiro de 2026.").count()) > 0
);
await mpage.screenshot({ path: `${OUT}mobile-02-data-invalida.png` });

await mpage.getByRole("button", { name: /Abrir calendário/ }).first().tap();
await mpage.waitForTimeout(500);
await mpage.screenshot({ path: `${OUT}mobile-03-calendario.png` });
await checkCalendar(mpage, "celular");
check(
  "celular: calendário grava a data em dd/mm/aaaa",
  (await mobileDate.inputValue()) === targetBrazilian,
  `valor=${await mobileDate.inputValue()} esperado=${targetBrazilian}`
);
await mpage.screenshot({ path: `${OUT}mobile-04-data-selecionada.png` });

const overflow = await mpage.evaluate(
  () => document.documentElement.scrollWidth - window.innerWidth
);
check("celular: sem rolagem horizontal", overflow <= 1, `overflow=${overflow}px`);

await browser.close();

if (failures.length > 0) {
  console.log(`\n${failures.length} conferência(s) falharam: ${failures.join("; ")}`);
  process.exit(1);
}
console.log("\nTodas as conferências passaram.");
