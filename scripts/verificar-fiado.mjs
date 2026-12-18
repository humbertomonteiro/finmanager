/**
 * Verificação da etapa Fiado + WhatsApp no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar, `npm run seed:emulator` aplicado e
 * `npm run dev` com VITE_FIREBASE_USE_EMULATOR=1 na porta 5173.
 *
 * Fluxos conferidos (viewport de celular):
 *  1. configurações: chave Pix salva;
 *  2. fiados: venda do seed aparece com vencimento no fim do mês;
 *  3. cobrança: link wa.me com mensagem codificada (Pix + total) e
 *     registro "Cobrança enviada em" após o clique;
 *  4. pagamento parcial: saldo cai, recibo em texto e em imagem (PNG);
 *  5. pagamento final: fiado quitado;
 *  6. fiado retroativo: selo "Atrasado" e modelo de cobrança vencida;
 *  7. desfazer pagamento restaura o saldo;
 *  8. dashboard: caixa reflete os recebimentos.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const EXE = process.env.CHROMIUM_PATH || "/opt/meta-chromium/chrome";
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-fiado/", import.meta.url).pathname;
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
const context = await browser.newContext({
  viewport: { width: 1366, height: 900 },
  acceptDownloads: true,
});
const page = await context.newPage();
page.on("dialog", async (dialog) => {
  console.log(`diálogo: ${dialog.message()}`);
  await dialog.accept();
});
// Nenhuma navegação real para o wa.me: só conferimos o href e o registro.
await page.route("https://wa.me/**", (route) => route.abort());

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

// ── 1. Configurações: Pix ───────────────────────────────────────────────────
await login("loja@exemplo.com");
await gotoView("Configurações");
await page.getByLabel("Nome da loja (aparece no recibo)").fill("Lojinha da Escola");
await page.getByLabel("Chave Pix da loja").fill("loja@exemplo.com");
await page.getByRole("button", { name: "Salvar configurações" }).click();
await page.waitForTimeout(1500);
let body = await bodyText();
check("configurações do fiado salvas", body.includes("Configurações do fiado salvas"));
await page.screenshot({ path: `${OUT}01-configuracoes.png` });

// ── 2. Fiados: seed com vencimento no fim do mês ────────────────────────────
await gotoView("Vendas Fiado");
body = await bodyText();
check("resumo mostra total a receber", body.toLowerCase().includes("total a receber"));
check("cliente do seed aparece", body.includes("Maria Souza"));
check("saldo do seed é R$ 19,80", body.includes("R$ 19,80"));
const endOfMonth = new Date(
  new Date().getFullYear(),
  new Date().getMonth() + 1,
  0
).toLocaleDateString("pt-BR");
check("vencimento derivado é o fim do mês", body.includes(endOfMonth), `esperado ${endOfMonth}`);
await page.screenshot({ path: `${OUT}02-fiados.png` });

// Viewport de celular: sem rolagem horizontal na tela de fiados.
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(600);
const overflow = await page.evaluate(
  () => document.documentElement.scrollWidth - window.innerWidth
);
check("tela de fiados cabe no celular sem rolagem horizontal", overflow <= 1, `overflow=${overflow}px`);
await page.screenshot({ path: `${OUT}02b-fiados-celular.png` });
await page.setViewportSize({ width: 1366, height: 900 });
await page.waitForTimeout(600);

// ── 3. Cobrança no WhatsApp ─────────────────────────────────────────────────
const chargeLink = page.getByRole("link", { name: "Cobrar no WhatsApp" }).first();
const href = await chargeLink.getAttribute("href");
const decoded = decodeURIComponent(href ?? "");
check("link wa.me com telefone normalizado", (href ?? "").startsWith("https://wa.me/5585999990001"));
check("mensagem traz a chave Pix", decoded.includes("Chave Pix para pagamento: loja@exemplo.com"));
check("mensagem traz o total", decoded.includes("19,80"));
check("mensagem é o lembrete (não vencida)", decoded.includes("lembrar do seu fiado"));
await chargeLink.click();
await page.waitForTimeout(1500);
body = await bodyText();
check("cobrança registrada aparece na tela", body.includes("Cobrança enviada em"));

// ── 4. Pagamento parcial + recibos ──────────────────────────────────────────
await page.getByRole("button", { name: "Registrar pagamento" }).first().click();
await page.waitForTimeout(500);
await page.getByLabel("Valor recebido (R$)").fill("9,80");
await page.waitForTimeout(400);
body = await bodyText();
check("prévia de alocação aparece", body.includes("Como o pagamento será aplicado"));
await page.getByRole("button", { name: "Confirmar pagamento" }).click();
await page.waitForTimeout(2000);
body = await bodyText();
check("saldo restante é R$ 10,00", body.includes("R$ 10,00"));
check("painel de recibo aparece", body.includes("Recibo do pagamento"));
const receiptLink = page.getByRole("link", { name: "Recibo em texto (WhatsApp)" });
const receiptHref = decodeURIComponent((await receiptLink.getAttribute("href")) ?? "").replace(/ /g, " ");
check("recibo em texto traz valor e saldo", receiptHref.includes("9,80") && receiptHref.includes("Saldo restante do fiado: R$ 10,00"));
const downloadPromise = page.waitForEvent("download", { timeout: 10000 }).catch(() => null);
await page.getByRole("button", { name: "Recibo em imagem" }).click();
const download = await downloadPromise;
check(
  "recibo em imagem baixa um PNG",
  !!download && download.suggestedFilename().endsWith(".png"),
  download ? download.suggestedFilename() : "sem download"
);
await page.screenshot({ path: `${OUT}03-pagamento-parcial.png` });

// ── 5. Pagamento final: quita ───────────────────────────────────────────────
await page.getByRole("button", { name: "Registrar pagamento" }).first().click();
await page.waitForTimeout(500);
await page.getByLabel("Valor recebido (R$)").fill("10,00");
await page.getByRole("button", { name: "Confirmar pagamento" }).click();
await page.waitForTimeout(2000);
body = await bodyText();
check("fiado quitado após pagamento final", body.includes("quitou o fiado"));
check("total a receber zerado", body.includes("R$ 0,00"));
await page.getByRole("tab", { name: /Quitados/ }).click();
await page.waitForTimeout(800);
body = await bodyText();
check("aba de quitados mostra a venda", body.includes("Quitado em"));

// ── 6. Fiado retroativo: atrasado ───────────────────────────────────────────
await gotoView("Transações");
await page.getByRole("button", { name: /Nova Transação/ }).first().click();
await page.waitForSelector("text=Criar Transação", { timeout: 10000 });
await page.getByRole("button", { name: /^Fiado/ }).click();
await page.waitForTimeout(500);
const lastMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 10);
const lastMonthCivil = lastMonth.toLocaleDateString("en-CA");
const [lastMonthYear, lastMonthMonth, lastMonthDay] = lastMonthCivil.split("-");
await page
  .getByLabel("Data", { exact: false })
  .first()
  .fill(`${lastMonthDay}/${lastMonthMonth}/${lastMonthYear}`);
await page.waitForTimeout(400);
const dueValue = await page.getByLabel("Vencimento do fiado").inputValue();
check("vencimento acompanha o fim do mês da venda", /^(30|31|28|29)\//.test(dueValue), `due=${dueValue}`);
const productInput = page.getByPlaceholder("Nome ou código do produto...");
await productInput.fill("Caderno pautado");
await page.waitForTimeout(700);
await page.locator('[role="option"]', { hasText: "Caderno pautado" }).first().click();
await page.waitForTimeout(400);
const customerInput = page.getByPlaceholder("Buscar cliente cadastrado...");
await customerInput.fill("João");
await page.waitForTimeout(700);
await page.locator('[role="option"]', { hasText: "João Pereira" }).first().click();
await page.getByRole("button", { name: "Criar Transação" }).click();
await page.waitForTimeout(2000);
await gotoView("Vendas Fiado");
body = await bodyText();
check("selo de atrasado aparece", /Atrasado há \d+ dias?/.test(body));
const overdueHref = decodeURIComponent(
  (await page.getByRole("link", { name: "Cobrar no WhatsApp" }).first().getAttribute("href")) ?? ""
);
check("modelo de atrasado é usado", overdueHref.includes("venceu em"));
await page.screenshot({ path: `${OUT}04-atrasado.png` });

// ── 7. Desfazer pagamento restaura o saldo ──────────────────────────────────
await page.getByRole("button", { name: "Registrar pagamento" }).first().click();
await page.waitForTimeout(500);
await page.getByLabel("Valor recebido (R$)").fill("5,00");
await page.getByRole("button", { name: "Confirmar pagamento" }).click();
await page.waitForTimeout(2000);
body = await bodyText();
check("pagamento parcial do atrasado deixa R$ 8,20", body.includes("R$ 8,20"));
if (!body.includes("Pagamentos")) {
  await page.locator("text=João Pereira").first().click();
  await page.waitForTimeout(800);
  body = await bodyText();
}
check("histórico mostra o pagamento", body.includes("Pagamentos") && body.includes("R$ 5,00"));
await page.getByRole("button", { name: "Desfazer" }).first().click();
await page.waitForTimeout(2000);
body = await bodyText();
check("desfazer restaura o saldo de R$ 13,20", body.includes("R$ 13,20") && body.includes("Pagamento desfeito"));
await page.screenshot({ path: `${OUT}05-desfeito.png` });

// Quita o atrasado para fechar o fluxo.
await page.getByRole("button", { name: "Registrar pagamento" }).first().click();
await page.waitForTimeout(500);
await page.getByLabel("Valor recebido (R$)").fill("13,20");
await page.getByRole("button", { name: "Confirmar pagamento" }).click();
await page.waitForTimeout(2000);
body = await bodyText();
check("pagamento final do atrasado quita", body.includes("quitou o fiado"));

// ── 8. Dashboard reflete o caixa ────────────────────────────────────────────
await gotoView("Dashboard");
await page.getByRole("button", { name: /Ver detalhamento/ }).click();
await page.waitForTimeout(800);
body = await bodyText();
// Recebimentos de fiado: 9,80 + 10,00 (Maria) + 13,20 (João) = 33,00.
check("dashboard mostra fiados recebidos no caixa", body.includes("Fiados recebidos") && body.includes("R$ 33,00"), body.slice(0, 400));
await page.screenshot({ path: `${OUT}06-dashboard.png` });

await browser.close();
if (failures.length > 0) {
  console.log(`\nVerificação Fiado/WhatsApp FALHOU em: ${failures.join("; ")}`);
  process.exit(1);
}
console.log("\nVerificação Fiado/WhatsApp concluída: todos os fluxos passaram.");
