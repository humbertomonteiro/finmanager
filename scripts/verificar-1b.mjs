/**
 * Verificação da Etapa 1B no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar, `npm run seed:emulator` aplicado e
 * `npm run dev` com VITE_FIREBASE_USE_EMULATOR=1 na porta 5173.
 *
 * Fluxos conferidos:
 *  1. login e dashboard com competência × caixa;
 *  2. venda à vista (Pix) baixa o estoque;
 *  3. fiado mostra base + acréscimo de 10% e salva com o total certo;
 *  4. edição da venda ajusta o estoque pelo delta e mantém a data;
 *  5. venda sem estoque falha sem gravar nada;
 *  6. login da conta legada migrada (seed-legacy + migrate-cents) lê os dados.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const EXE = process.env.CHROMIUM_PATH || "/opt/meta-chromium/chrome";
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-1b/", import.meta.url).pathname;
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
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
page.on("dialog", async (dialog) => {
  console.log(`diálogo: ${dialog.message()}`);
  await dialog.accept();
});

async function login(email) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill("senha123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForSelector("text=Dashboard", { timeout: 15000 });
  await page.waitForTimeout(1500);
}

async function bodyText() {
  return (await page.locator("body").innerText()).replace(/ /g, " ");
}

async function gotoView(label) {
  await page.getByRole("button", { name: label, exact: false }).first().click();
  await page.waitForTimeout(1200);
}

async function stockOf(productName) {
  await gotoView("Produtos");
  const card = page.locator("text=" + productName).first();
  await card.waitFor({ timeout: 10000 });
  const text = await page.locator("body").innerText();
  const match = text.match(new RegExp(`${productName}[\\s\\S]{0,300}?(\\d+) unid\\.`));
  return match ? Number(match[1]) : null;
}

async function addProductToForm(search, quantity) {
  const input = page.getByPlaceholder("Nome ou código do produto...");
  await input.fill(search);
  await page.waitForTimeout(700);
  await page.locator('[role="option"]', { hasText: search }).first().click();
  await page.waitForTimeout(500);
  if (quantity > 1) {
    const qty = page.getByLabel("Quantidade").last();
    await qty.fill(String(quantity));
    await page.waitForTimeout(300);
  }
}

// ── 1. Login e dashboard ────────────────────────────────────────────────────
await login("loja@exemplo.com");
const dashText = (await page.locator("body").innerText()).toLowerCase();
check("dashboard mostra competência", dashText.includes("vendido (competência)"));
check("dashboard mostra saldo em caixa", dashText.includes("saldo em caixa"));
check("dashboard mostra fiado a receber", dashText.includes("a receber (fiado)"));
check("dashboard carrega dados do seed", dashText.includes("r$ 72,00") || dashText.includes("72,00"));
await page.screenshot({ path: `${OUT}01-dashboard.png` });

const cadernoBefore = await stockOf("Caderno pautado 96 folhas");
console.log(`estoque inicial do caderno: ${cadernoBefore}`);

// ── 2. Venda à vista ────────────────────────────────────────────────────────
await gotoView("Transações");
await page.getByRole("button", { name: /Nova Transação/ }).first().click();
await page.waitForSelector("text=Criar Transação", { timeout: 10000 });
await addProductToForm("Caderno pautado", 2);
await page.locator("select", { has: page.locator('option[value="pix"]') }).first().selectOption("pix");
await page.getByRole("button", { name: "Criar Transação" }).click();
await page.waitForTimeout(2000);
let body = await bodyText();
check("venda à vista aparece na lista", body.includes("R$ 24,00"));
const cadernoAfterSale = await stockOf("Caderno pautado 96 folhas");
check(
  "estoque baixou 2 unidades",
  cadernoBefore !== null && cadernoAfterSale === cadernoBefore - 2,
  `antes=${cadernoBefore} depois=${cadernoAfterSale}`
);

// ── 3. Fiado com acréscimo ──────────────────────────────────────────────────
await gotoView("Transações");
await page.getByRole("button", { name: /Nova Transação/ }).first().click();
await page.waitForSelector("text=Criar Transação", { timeout: 10000 });
await page.getByRole("button", { name: /^Fiado/ }).click();
await page.waitForTimeout(500);
await addProductToForm("Lápis de cor", 1);
body = await bodyText();
check("resumo mostra acréscimo de fiado", body.includes("Acréscimo fiado (10%)"));
check("resumo mostra total com acréscimo", body.includes("R$ 19,80"));
const customerInput = page.getByPlaceholder("Buscar cliente cadastrado...");
await customerInput.fill("Maria");
await page.waitForTimeout(700);
await page.locator('[role="option"]', { hasText: "Maria Souza" }).first().click();
await page.getByRole("button", { name: "Criar Transação" }).click();
await page.waitForTimeout(2000);
await gotoView("Vendas Fiado");
body = await bodyText();
check("fiado salvo com total R$ 19,80", body.includes("19,80"));
await page.screenshot({ path: `${OUT}02-fiado.png` });

// ── 4. Edição: delta de estoque e data preservada ───────────────────────────
await gotoView("Transações");
const saleCard = page.locator("text=R$ 24,00").first();
await saleCard.click();
await page.waitForTimeout(800);
body = await bodyText();
const dateMatch = body.match(/Data\s*(\d{2}\/\d{2}\/\d{4})/);
const originalDate = dateMatch?.[1];
console.log(`data original da venda: ${originalDate}`);
await page.getByRole("button", { name: /Editar/ }).click();
await page.waitForSelector("text=Atualizar Transação", { timeout: 10000 });
const dateValue = await page.getByLabel(/Data do lançamento/).inputValue();
check("formulário de edição abre com a data original em dd/mm/aaaa", dateValue === originalDate, `date=${dateValue}`);
await page.getByLabel("Quantidade").first().fill("3");
await page.waitForTimeout(400);
await page.getByRole("button", { name: "Atualizar Transação" }).click();
await page.waitForTimeout(2000);
const cadernoAfterEdit = await stockOf("Caderno pautado 96 folhas");
check(
  "edição baixou só o delta (1 unidade)",
  cadernoAfterSale !== null && cadernoAfterEdit === cadernoAfterSale - 1,
  `antes=${cadernoAfterSale} depois=${cadernoAfterEdit}`
);
await gotoView("Transações");
body = await bodyText();
check("venda editada vale R$ 36,00", body.includes("R$ 36,00"));

// ── 5. Estoque insuficiente falha sem gravar ────────────────────────────────
const txCountBefore = (body.match(/R\$ /g) || []).length;
await page.getByRole("button", { name: /Nova Transação/ }).first().click();
await page.waitForSelector("text=Criar Transação", { timeout: 10000 });
await addProductToForm("Papel A4", 999);
await page.getByRole("button", { name: "Criar Transação" }).click();
await page.waitForTimeout(2000);
body = await bodyText();
check(
  "venda sem estoque é recusada com mensagem",
  /estoque insuficiente/i.test(body)
);
await page.getByRole("button", { name: "Cancelar" }).click();
await page.waitForTimeout(1000);
const papelStock = await stockOf("Papel A4 500 folhas");
check("estoque do papel não mudou", papelStock === 15, `estoque=${papelStock}`);

// ── 6. Conta legada migrada ─────────────────────────────────────────────────
const logout = page.getByRole("button", { name: /Sair/ });
if (await logout.count()) {
  await logout.first().click();
  await page.waitForTimeout(1500);
}
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector("text=Entrar", { timeout: 15000 });
await login("loja-legado@exemplo.com");
await gotoView("Transações");
body = await bodyText();
check("conta legada lê venda migrada", body.includes("R$ 27,00"));
check("fiado corrigido aparece com acréscimo", body.includes("13,20") || body.includes("R$ 13,20"));
await page.screenshot({ path: `${OUT}03-legado-migrado.png` });

await browser.close();
if (failures.length > 0) {
  console.log(`\nVerificação 1B FALHOU em: ${failures.join("; ")}`);
  process.exit(1);
}
console.log("\nVerificação 1B concluída: todos os fluxos passaram.");
