/**
 * Verificação do assistente de precificação no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar (projeto loja-formando-futuros),
 * seed de precificação aplicado e `npm run dev` com
 * VITE_FIREBASE_USE_EMULATOR=1.
 *
 * Fluxos conferidos:
 *  1. página de Precificação: produto de R$ 10 sugere preço com a
 *     margem configurada e mostra cenários Pix/cartão/fiado;
 *  2. serviço gráfico (material R$ 15 + 2h) sugere o valor e cria o
 *     pedido pré-preenchido;
 *  3. lista de margens: classifica boa/apertada/sem lucro e ajusta o
 *     preço de um produto;
 *  4. cadastro de produto: assistente sugere e aplica o preço;
 *  5. serviço no '+' e pedido: assistente presente;
 *  6. celular: página de Precificação legível.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const EXE =
  process.env.CHROMIUM_PATH ||
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell`;
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-precificacao/", import.meta.url).pathname;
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

// 1. Simulador: produto de R$ 10 (margem 30%, contas 15%, taxa 4%)
//    Pix: 1000 / (1 − 0,30 − 0,15) = 1818,18 → R$ 18,19
await gotoView(page, "Precificação");
await page.getByLabel(/Quanto você pagou no produto/).fill("10,00");
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}01-simulador-produto.png` });
let body = await bodyText(page);
check("simulador sugere R$ 18,19 no Pix", body.includes("18,19"), body.slice(0, 200));
check("simulador mostra cenário cartão", /cartão/i.test(body));
check("simulador mostra preço mínimo", body.includes("Preço mínimo"));
check("simulador mostra para onde vai o preço", body.includes("Para onde vai"));

// 2. Simulador: serviço gráfico R$ 15 + 2h a R$ 25/h
//    base 6500 / (1 − 0,30 − 0,15) = 11818,18 → R$ 118,19
await page.getByRole("button", { name: "Serviço ou pedido" }).click();
await page.getByLabel(/Custo do material/).fill("15,00");
await page.getByLabel(/Tempo de trabalho/).fill("2");
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}02-simulador-servico.png` });
body = await bodyText(page);
check("serviço sugere R$ 118,19", body.includes("118,19"));

// 3. Criar pedido com o valor calculado
await page.getByRole("button", { name: "Criar pedido com este valor" }).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}03-pedido-preenchido.png` });
body = await bodyText(page);
check("pedido abre com preço calculado", body.includes("preço calculado"));
const totalValue = await page.locator("#order-total").inputValue();
check("total do pedido vem preenchido", totalValue.includes("118"), totalValue);
await page.getByRole("button", { name: "Cancelar" }).first().click();
await page.waitForTimeout(800);

// 4. Margens dos produtos + ajuste de preço
await gotoView(page, "Precificação");
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}04-margens.png` });
body = await bodyText(page);
check("lista classifica sem lucro", body.includes("Sem lucro"));
check("lista classifica margem apertada", body.includes("Margem apertada"));
check("lista classifica margem boa", body.includes("Margem boa"));
await page.getByRole("button", { name: "Ajustar preço" }).first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}05-ajustar-preco.png` });
body = await bodyText(page);
check("editor mostra preço sugerido", body.includes("Sugerido para ganhar"));
await page.getByRole("button", { name: "Salvar preço" }).click();
await page.waitForTimeout(1200);
body = await bodyText(page);
check("preço ajustado salva", body.includes("Preço atualizado"));

// 5. Cadastro de produto com assistente
await gotoView(page, "Produtos");
await page.getByRole("button", { name: "Novo registro" }).first().click();
await page.waitForTimeout(800);
await page.getByRole("button", { name: /Cadastrar produto no estoque/ }).click();
await page.waitForTimeout(800);
await page.getByLabel(/Nome do produto/).fill("Estojo de tecido");
await page.getByLabel(/Preço de custo/).fill("10,00");
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}06-cadastro-produto.png` });
body = await bodyText(page);
check("cadastro mostra ajuda para precificar", body.includes("Ajuda para precificar"));
await page.getByRole("button", { name: "Usar este preço" }).click();
await page.waitForTimeout(400);
const saleValue = await page.locator("#product-sale-price").inputValue();
check("preço sugerido aplicado no campo", saleValue.includes("18"), saleValue);
await page.getByRole("button", { name: "Cancelar" }).first().click();
await page.waitForTimeout(800);
// Garante o painel fechado antes de reabrir (clique no fundo fecha).
await page.mouse.click(30, 300);
await page.waitForTimeout(800);

// 6. Serviço no '+' com assistente
await page.getByRole("button", { name: "Novo registro" }).first().click();
await page.waitForTimeout(800);
await page.getByRole("button", { name: /Serviço, recebe agora/ }).click();
await page.waitForTimeout(800);
await page.getByLabel(/Custo do material/).fill("15,00");
await page.getByLabel(/Tempo de trabalho/).fill("2");
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}07-servico-assistente.png` });
body = await bodyText(page);
check("serviço mostra ajuda para precificar", body.includes("Ajuda para precificar"));
await page.getByRole("button", { name: "Usar este preço" }).click();
await page.waitForTimeout(400);
const serviceValue = await page.locator("#transaction-value").inputValue();
check("valor do serviço aplicado", serviceValue.includes("118"), serviceValue);

// ── Celular ──────────────────────────────────────────────────────────────
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
});
const mpage = await mobile.newPage();
await login(mpage);
await mpage.getByRole("button", { name: "Mais" }).click();
await mpage.waitForTimeout(600);
await mpage.getByRole("button", { name: "Precificação", exact: true }).click();
await mpage.waitForTimeout(1000);
await mpage.getByLabel(/Quanto você pagou no produto/).fill("10,00");
await mpage.waitForTimeout(600);
await mpage.screenshot({ path: `${OUT}08-mobile-precificacao.png` });
body = await bodyText(mpage);
check("celular mostra a sugestão", body.includes("18,19"));

await browser.close();

if (failures.length > 0) {
  console.log(`\n${failures.length} conferência(s) falharam: ${failures.join("; ")}`);
  process.exit(1);
}
console.log("\nTodas as conferências passaram.");
