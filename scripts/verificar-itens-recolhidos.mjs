/**
 * Verificação dos itens recolhidos no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar (projeto loja-formando-futuros),
 * seed de itens aplicado e `npm run dev` com VITE_FIREBASE_USE_EMULATOR=1.
 *
 * Fluxos conferidos:
 *  1. lista de transações: venda com 8 itens mostra prévia compacta
 *     ("2× Caderno... e mais 7 itens"), sem despejar a lista inteira;
 *  2. detalhe: itens começam recolhidos (5 visíveis) e expandem no toque;
 *  3. pedido com 8 itens: mesmo recolhimento no detalhe, total sempre visível;
 *  4. celular: lista compacta com alvos de toque grandes.
 *
 * MODE=antes captura o comportamento antigo (sem as conferências novas).
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const EXE =
  process.env.CHROMIUM_PATH ||
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell`;
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const MODE = process.env.MODE || "depois";
const OUT = new URL(
  `../../screenshots-itens-recolhidos/${MODE}/`,
  import.meta.url
).pathname;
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

const browser = await chromium.launch({ executablePath: EXE });

async function login(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.getByLabel("E-mail").fill("loja@exemplo.com");
  await page.locator("#auth-password").fill("senha123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForSelector("text=/Saldo em caixa/i", { timeout: 15000 });
  await page.waitForTimeout(1500);
}

async function bodyText(page) {
  return (await page.locator("body").innerText()).replace(/ /g, " ");
}

async function gotoView(page, label) {
  await page.getByRole("button", { name: label, exact: false }).first().click();
  await page.waitForTimeout(1200);
}

// ── Desktop ──────────────────────────────────────────────────────────────
const context = await browser.newContext({
  viewport: { width: 1366, height: 900 },
});
const page = await context.newPage();
page.on("dialog", async (dialog) => {
  await dialog.accept();
});
await login(page);

// 1. Lista de transações: prévia compacta
await gotoView(page, "Transações");
await page.screenshot({ path: `${OUT}01-lista-transacoes.png` });
let body = await bodyText(page);
if (MODE === "depois") {
  check(
    "lista mostra prévia 'e mais 7 itens'",
    body.includes("e mais 7 itens")
  );
  check(
    "lista não despeja o último item",
    !body.includes("Estojo de tecido")
  );
  check("lista mantém a contagem de itens", body.includes("8 itens"));
}

// 2. Detalhe da venda com cliente: recolhido → expandido
await page
  .getByRole("button", { name: /Maria Souza/ })
  .first()
  .click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}02-detalhe-recolhido.png` });
body = await bodyText(page);
if (MODE === "depois") {
  check(
    "detalhe começa recolhido (sem o 8º item)",
    !body.includes("Estojo de tecido × 1")
  );
  const expand = page.getByRole("button", { name: /Ver todos os 8 itens/ });
  check("botão 'Ver todos os 8 itens' existe", (await expand.count()) > 0);
  await expand.first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}03-detalhe-expandido.png` });
  body = await bodyText(page);
  check("expandido mostra o 8º item", body.includes("Estojo de tecido × 1"));
  check(
    "expandido mostra subtotal do item",
    body.includes("R$ 15,00") || body.includes("R$ 15,00")
  );
}
await page.getByRole("button", { name: "Fechar" }).click();
await page.waitForTimeout(500);

// 3. Pedido com 8 itens: recolhido com total visível
await gotoView(page, "Pedidos da Gráfica");
await page.getByText("Kit volta às aulas").first().click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}04-pedido-recolhido.png` });
body = await bodyText(page);
if (MODE === "depois") {
  check("pedido mostra o total mesmo recolhido", body.includes("Total do pedido"));
  check(
    "pedido recolhido não mostra o 8º item",
    !body.includes("Impressão Estojo de tecido")
  );
  const expandOrder = page.getByRole("button", {
    name: /Ver todos os 8 itens/,
  });
  await expandOrder.first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}05-pedido-expandido.png` });
  body = await bodyText(page);
  check(
    "pedido expandido mostra o 8º item",
    body.includes("Impressão Estojo de tecido")
  );
}

// ── Celular ──────────────────────────────────────────────────────────────
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
const mpage = await mobile.newPage();
mpage.on("dialog", async (dialog) => {
  await dialog.accept();
});
await login(mpage);
await gotoView(mpage, "Transações");
await mpage.screenshot({ path: `${OUT}06-mobile-lista.png` });
await mpage
  .getByRole("button", { name: /Maria Souza/ })
  .first()
  .click();
await mpage.waitForTimeout(800);
await mpage.screenshot({ path: `${OUT}07-mobile-detalhe.png` });
if (MODE === "depois") {
  const mbody = await bodyText(mpage);
  check(
    "celular: detalhe recolhido com botão de expandir",
    mbody.includes("Ver todos os 8 itens")
  );
}

await browser.close();
if (failures.length > 0) {
  console.log(`\n${failures.length} conferência(s) falharam: ${failures.join("; ")}`);
  process.exit(1);
}
console.log("\nTodas as conferências passaram.");
