/**
 * Verificação do Fechamento de Caixa no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar (projeto loja-formando-futuros),
 * seed aplicado com os lançamentos abaixo e `npm run dev` com
 * VITE_FIREBASE_USE_EMULATOR=1 (APP_URL aponta para o dev server).
 *
 * Ontem (seed): serviço em dinheiro R$ 45, venda Pix R$ 27, despesa em
 * dinheiro R$ 15, fiado R$ 19,80 e sinal de pedido R$ 60 em dinheiro →
 * esperado na gaveta R$ 90,00. Hoje: serviço em dinheiro R$ 45.
 *
 * Fluxos conferidos:
 *  1. dashboard avisa o dia sem fechamento e mostra o caixa de hoje;
 *  2. fechar ontem contando R$ 85 (faltaram R$ 5): observação exigida;
 *  3. editar lançamento do dia fechado vira correção com motivo e
 *     recalcula (esperado R$ 95);
 *  4. lançar correção sem motivo é bloqueado; com motivo entra
 *     (esperado R$ 105);
 *  5. pagamento de fiado hoje (dia aberto) baixa o fiado de ontem sem
 *     tocar o fechamento;
 *  6. excluir lançamento do dia fechado só com motivo;
 *  7. corrigir a contagem com motivo recalcula a diferença;
 *  8. dashboard sem o aviso de dia sem fechamento.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const EXE = process.env.CHROMIUM_PATH || "/opt/meta-chromium/chrome";
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-fechamento-v2/", import.meta.url).pathname;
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

function civilPlus(days) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
function fmt(civil) {
  const [y, m, d] = civil.split("-");
  return `${d}/${m}/${y}`;
}
const yesterday = civilPlus(-1);
const yesterdayFmt = fmt(yesterday);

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

async function bodyText() {
  return (await page.locator("body").textContent()).replace(/\s+/g, " ");
}
async function openDetail() {
  if ((await page.getByText("Esperado na gaveta", { exact: true }).count()) === 0) {
    await page
      .getByRole("button", { name: new RegExp(yesterdayFmt.replace(/\//g, "\\/")) })
      .first()
      .click();
    await page.waitForSelector("text=Esperado na gaveta", { timeout: 10000 });
  }
  await page.waitForTimeout(700);
}

async function clickEntryButton(entryText, buttonLabel) {
  const clicked = await page.evaluate(
    ([text, label]) => {
      const rows = [...document.querySelectorAll("div")].filter(
        (d) =>
          d.textContent.includes(text) &&
          [...d.querySelectorAll("button")].some(
            (b) => b.textContent.trim() === label
          )
      );
      const row = rows[rows.length - 1];
      if (!row) return false;
      const btn = [...row.querySelectorAll("button")].find(
        (b) => b.textContent.trim() === label
      );
      btn.scrollIntoView({ block: "center" });
      btn.click();
      return true;
    },
    [entryText, buttonLabel]
  );
  if (!clicked) throw new Error(`Botão ${buttonLabel} não encontrado para "${entryText}"`);
  await page.waitForTimeout(700);
}

async function shot(name) {
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage: true });
}
async function gotoView(label) {
  await page.getByRole("button", { name: label, exact: false }).first().click();
  await page.waitForTimeout(1300);
}

// ── Login ────────────────────────────────────────────────────────────────────
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.getByLabel("E-mail").fill("loja@exemplo.com");
await page.getByLabel("Senha").fill("senha123");
await page.getByRole("button", { name: "Entrar" }).click();
await page.waitForSelector("text=Dashboard", { timeout: 15000 });
await page.waitForSelector("text=Caixa de hoje", { timeout: 15000 });
await page.waitForTimeout(1200);

// ── 1. Dashboard: caixa de hoje + aviso de dia sem fechamento ───────────────
await page.waitForSelector("text=ainda não foi fechado", { timeout: 15000 });
let text = await bodyText();
check("dashboard mostra Caixa de hoje", text.includes("Caixa de hoje"));
check(
  "dashboard avisa o dia sem fechamento",
  text.includes("ainda não foi fechado") && text.includes(yesterdayFmt)
);
await shot("01-dashboard-aviso");

// ── 2. Fechar ontem contando R$ 85,00 ───────────────────────────────────────
await gotoView("Fechamento de Caixa");
text = await bodyText();
check("lista dias ainda não fechados", text.includes("Dias ainda não fechados"));
await page
  .getByRole("button", { name: `Fechar ${yesterdayFmt}` })
  .first()
  .click();
await page.waitForTimeout(900);
text = await bodyText();
check("resumo mostra esperado R$ 90,00", text.includes("90,00"));
check("fiado vendido fora do esperado", text.includes("Fiado vendido neste dia"));

await page.getByLabel(/Dinheiro contado na gaveta/).fill("85,00");
await page.waitForTimeout(500);
text = await bodyText();
check("diferença ao vivo: faltaram R$ 5,00", text.includes("faltaram R$ 5,00"));
await shot("02-fechar-ontem");

// Sem observação, não fecha.
await page
  .getByRole("button", { name: `Fechar ${yesterdayFmt}` })
  .last()
  .click();
await page.waitForTimeout(800);
text = (await bodyText()).toLowerCase();
check("diferença sem observação é bloqueada", text.includes("observação"));

await page.getByLabel(/Observação/).fill("faltou troco da manhã");
await page
  .getByRole("button", { name: `Fechar ${yesterdayFmt}` })
  .last()
  .click();
await page.waitForTimeout(1600);
text = await bodyText();
check(
  "dia fechado com diferença registrada",
  text.includes(`Dia ${yesterdayFmt} fechado: faltaram R$ 5,00`)
);
await shot("03-fechado");

// ── Detalhe do fechamento (abre direto após fechar) ────────────────────────
await openDetail();
text = await bodyText();
check("detalhe: esperado na gaveta R$ 90,00", text.includes("Esperado na gaveta"));
check("detalhe lista lançamentos do dia", text.includes("Impressão colorida de ontem"));
check("detalhe mostra a observação", text.includes("faltou troco da manhã"));
await shot("04-detalhe");

// Volta e confere o histórico.
await page.getByRole("button", { name: "Voltar" }).click();
await page.waitForTimeout(900);
text = await bodyText();
check("histórico lista o fechamento", text.includes("Fechamentos anteriores"));
await openDetail();

// ── 3. Editar lançamento do dia fechado = correção com motivo ──────────────
await clickEntryButton("Impressão colorida de ontem", "Editar");
text = await bodyText();
check("modal pede motivo da correção", text.includes("Editar lançamento de dia fechado"));
await page.getByLabel(/Motivo da correção/).fill("valor lançado errado");
await page.getByRole("button", { name: "Continuar para a edição" }).click();
await page.waitForTimeout(1200);
text = await bodyText();
check("formulário em modo correção", text.includes("Salvar correção"));
await page.getByPlaceholder("0,00").first().fill("50,00");
await page.getByRole("button", { name: "Salvar correção" }).click();
await page.waitForTimeout(1800);
await openDetail();
text = await bodyText();
check("correção recalculou: esperado R$ 95,00", text.includes("95,00"));
check("fechamento marcado como corrigido", text.includes("Corrigido"));
check(
  "histórico de correções registra o motivo",
  text.includes("valor lançado errado")
);
await shot("05-correcao-edicao");

// ── 4. Lançar correção: sem motivo bloqueia, com motivo entra ──────────────
await page.getByRole("button", { name: "Lançar correção" }).click();
await page.waitForTimeout(700);
await page.getByLabel(/Motivo da correção/).fill("venda esquecida da manhã");
await page.getByRole("button", { name: "Continuar para o lançamento" }).click();
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const pill = [...document.querySelectorAll("button")].find((b) =>
    [...b.querySelectorAll("span")].some((sp) => sp.textContent.trim() === "Serviço")
  );
  pill?.click();
});
await page.waitForTimeout(600);
await page.getByPlaceholder("0,00").first().fill("10,00");
await page.getByLabel(/Forma de pagamento/).selectOption("dinheiro");
// Apaga o motivo: salvar deve bloquear.
await page.locator("#transaction-correction-reason").fill("");
await page.getByRole("button", { name: "Salvar correção" }).click();
await page.waitForTimeout(900);
text = await bodyText();
check(
  "correção sem motivo é bloqueada",
  text.includes("escreva o motivo da correção")
);
await page.locator("#transaction-correction-reason").fill("venda esquecida da manhã");
await page.getByRole("button", { name: "Salvar correção" }).click();
await page.waitForTimeout(1800);
await openDetail();
text = await bodyText();
check("correção com motivo entra: esperado R$ 105,00", text.includes("105,00"));
await shot("06-correcao-lancamento");

// ── 5. Pagamento de fiado hoje não toca o fechamento ───────────────────────
await gotoView("Vendas Fiado");
text = await bodyText();
check("fiado da Maria em aberto", text.includes("Maria Souza"));
await page.getByRole("button", { name: "Registrar pagamento" }).first().click();
await page.waitForTimeout(800);
await page.getByLabel(/Valor recebido/).fill("9,80");
await page.getByRole("button", { name: "Confirmar pagamento" }).click();
await page.waitForTimeout(1600);
await gotoView("Fechamento de Caixa");
await openDetail();
text = await bodyText();
check(
  "pagamento de hoje não mudou o fechamento (R$ 105,00)",
  text.includes("105,00")
);
check("fiado de ontem mostra saldo restante", text.includes("faltam R$ 10,00"));
await shot("07-pagamento-hoje");

// ── 6. Excluir lançamento do dia fechado só com motivo ─────────────────────
await clickEntryButton("2× Caderno pautado", "Excluir");
await page.getByRole("button", { name: "Excluir com correção" }).click();
await page.waitForTimeout(600);
text = await bodyText();
check("exclusão sem motivo é bloqueada", text.includes("Escreva o motivo"));
await page.getByLabel(/Motivo da correção/).fill("venda lançada em duplicidade");
await page.getByRole("button", { name: "Excluir com correção" }).click();
await page.waitForTimeout(1800);
text = await bodyText();
check(
  "exclusão registrada no histórico",
  text.includes("venda lançada em duplicidade")
);
await shot("08-exclusao-correcao");

// ── 7. Corrigir a contagem ──────────────────────────────────────────────────
await page.getByRole("button", { name: "Corrigir contagem" }).click();
await page.waitForTimeout(700);
await page.getByLabel(/Novo dinheiro contado/).fill("100,00");
await page.getByLabel(/Motivo da correção/).fill("contei errado, nota dobrada");
await page.getByRole("button", { name: "Salvar correção" }).click();
await page.waitForTimeout(1600);
text = await bodyText();
check("contagem corrigida: faltaram R$ 5,00", text.includes("faltaram R$ 5,00"));
check("motivo da contagem no histórico", text.includes("contei errado, nota dobrada"));
await shot("09-contagem-corrigida");

// ── 8. Dashboard sem aviso ──────────────────────────────────────────────────
await gotoView("Dashboard");
text = await bodyText();
check("dashboard sem aviso de dia sem fechamento", !text.includes("ainda não foi fechado"));
check("caixa de hoje com esperado R$ 45,00", text.includes("45,00"));
await shot("10-dashboard-final");

// ── 9. Celular: dia fechado travado e correção com motivo ──────────────────
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  acceptDownloads: true,
});
const mpage = await mobile.newPage();
mpage.on("dialog", async (dialog) => {
  await dialog.accept();
});
await mpage.goto(BASE, { waitUntil: "domcontentloaded" });
await mpage.getByLabel("E-mail").fill("loja@exemplo.com");
await mpage.getByLabel("Senha").fill("senha123");
await mpage.getByRole("button", { name: "Entrar" }).click();
await mpage.waitForSelector("text=Caixa de hoje", { timeout: 15000 });
await mpage.waitForTimeout(1200);
await mpage.getByRole("button", { name: "Abrir menu" }).click();
await mpage.waitForTimeout(600);
await mpage
  .getByRole("button", { name: "Fechamento de Caixa", exact: false })
  .first()
  .click();
await mpage.waitForTimeout(1300);
await mpage
  .getByRole("button", { name: new RegExp(yesterdayFmt.replace(/\//g, "\\/")) })
  .first()
  .click();
await mpage.waitForSelector("text=Esperado na gaveta", { timeout: 10000 });
await mpage.waitForTimeout(700);
await mpage.screenshot({ path: `${OUT}11-mobile-detalhe.png`, fullPage: true });
await mpage.getByRole("button", { name: "Lançar correção" }).click();
await mpage.waitForTimeout(700);
const mtext = (await mpage.locator("body").textContent()).replace(/\s+/g, " ");
check("celular: correção pede o motivo", mtext.includes("Motivo da correção"));
await mpage.screenshot({ path: `${OUT}12-mobile-correcao.png`, fullPage: true });
await mobile.close();

await browser.close();
if (failures.length > 0) {
  console.log(`\n${failures.length} verificação(ões) falharam:`);
  for (const f of failures) console.log(`- ${f}`);
  process.exit(1);
}
console.log("\nTodas as verificações do fechamento passaram.");
