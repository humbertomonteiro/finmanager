/**
 * Verificação da etapa UX de registro no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar (projeto loja-formando-futuros),
 * seed aplicado e `npm run dev` com VITE_FIREBASE_USE_EMULATOR=1 na 5173.
 *
 * Fluxos conferidos:
 *  1. botão '+': tipo "Pedido" ao lado dos tipos de transação;
 *  2. Pedido abre o formulário de pedido da gráfica;
 *  3. busca de cliente ignora acentos ("joao" encontra João Pereira);
 *  4. "Novo cliente" cadastra inline e já deixa selecionado;
 *  5. pedido criado pelo '+' nasce aguardando sinal e cai na tela de pedidos;
 *  6. fiado usa o mesmo seletor e encontra o cliente recém-criado;
 *  7. celular: mesmo fluxo com alvos de toque grandes.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const EXE =
  process.env.CHROMIUM_PATH ||
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell`;
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-ux-registro/", import.meta.url).pathname;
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
  await page.getByLabel("Senha").fill("senha123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForSelector("text=Dashboard", { timeout: 15000 });
  await page.waitForTimeout(1500);
}

async function bodyText(page) {
  return (await page.locator("body").innerText()).replace(/ /g, " ");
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

// 1. '+' mostra o tipo Pedido
await page.getByRole("button", { name: "Nova Transação" }).last().click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}01-menu-mais.png` });
const panel = page.locator('div[class*="panelOverlay"]');
const pedidoPill = panel.getByRole("button", { name: /Pedido Pedido da gráfica/ });
check("botão '+' inclui o tipo Pedido", (await pedidoPill.count()) > 0);

// 2. Pedido abre o formulário de pedido
await pedidoPill.first().click();
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}02-formulario-pedido.png` });
check(
  "Pedido abre o formulário de pedido",
  (await page.getByLabel("Descrição do pedido").count()) > 0
);

// 3. Busca ignora acentos
await page.getByLabel("Buscar cliente").fill("joao");
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}03-busca-cliente.png` });
check(
  'busca "joao" encontra João Pereira',
  (await page.getByText("João Pereira").count()) > 0
);

// 4. Novo cliente inline
await page.getByLabel("Buscar cliente").fill("Fernanda");
await page.waitForTimeout(400);
await page.getByText('Novo cliente "Fernanda"').click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}04-novo-cliente-inline.png` });
await page.getByLabel("Nome do novo cliente").fill("Fernanda Costa");
await page.getByLabel("Telefone do novo cliente").fill("85 91111-0009");
await page.getByRole("button", { name: "Salvar e usar" }).click();
await page.waitForTimeout(1200);
check(
  "cliente novo fica selecionado sem sair do formulário",
  (await bodyText(page)).includes("Fernanda Costa")
);

// 5. Cria o pedido e cai na tela de pedidos, aguardando sinal
await page.getByLabel("Descrição do pedido").fill("20 copos personalizados");
await page.getByLabel("Valor total (R$)").fill("150,00");
await page.getByRole("button", { name: "Criar pedido" }).click();
await page.waitForTimeout(2000);
await page.screenshot({ path: `${OUT}05-pedido-criado.png` });
const afterCreate = await bodyText(page);
check(
  "pedido criado aparece na tela de pedidos",
  afterCreate.includes("20 copos personalizados")
);
check(
  "pedido nasce aguardando sinal",
  /aguardando sinal/i.test(afterCreate)
);

// 6. Fiado usa o mesmo seletor e encontra o cliente recém-criado
await page.getByRole("button", { name: "Nova Transação" }).last().click();
await page.waitForTimeout(700);
await panel.getByRole("button", { name: /^Fiado Pagar depois/ }).first().click();
await page.waitForTimeout(500);
await page.getByLabel("Buscar cliente").fill("fernanda");
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}06-fiado-mesmo-seletor.png` });
check(
  "fiado encontra o cliente criado no pedido",
  (await page.getByText("Fernanda Costa").count()) > 0
);
await page.getByText("Fernanda Costa").first().click();
await page.waitForTimeout(400);
check(
  "cliente selecionado no fiado",
  (await bodyText(page)).includes("85 91111-0009")
);

// ── Celular ──────────────────────────────────────────────────────────────
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const mpage = await mobile.newPage();
mpage.on("dialog", async (dialog) => {
  await dialog.accept();
});
await login(mpage);
await mpage.getByRole("button", { name: "Nova Transação" }).last().click();
await mpage.waitForTimeout(800);
await mpage.locator('div[class*="panelOverlay"]').getByRole("button", { name: /Pedido Pedido da gráfica/ }).first().click();
await mpage.waitForTimeout(600);
await mpage.screenshot({ path: `${OUT}07-mobile-pedido.png` });
check(
  "celular: Pedido abre o formulário",
  (await mpage.getByLabel("Descrição do pedido").count()) > 0
);
await mpage.getByLabel("Buscar cliente").tap();
await mpage.waitForTimeout(600);
await mpage.screenshot({ path: `${OUT}08-mobile-busca.png` });
check(
  "celular: busca mostra clientes recentes",
  /clientes recentes/i.test(await bodyText(mpage))
);

await browser.close();

if (failures.length > 0) {
  console.log(`\n${failures.length} conferência(s) falharam: ${failures.join("; ")}`);
  process.exit(1);
}
console.log("\nTodas as conferências passaram.");
