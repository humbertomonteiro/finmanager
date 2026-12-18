/**
 * Verificação da etapa Pedidos da Gráfica no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar (projeto loja-formando-futuros),
 * seed aplicado e `npm run dev` com VITE_FIREBASE_USE_EMULATOR=1 na 5173.
 *
 * Fluxos conferidos:
 *  1. configurações: Pix salvo e campo da mensagem de pedido pronto;
 *  2. pedido sem sinal: produção bloqueada com explicação;
 *  3. sinal de valor livre: recibo em texto e imagem (PNG), produção liberada;
 *  4. pronto: link wa.me com saldo + Pix e registro do aviso;
 *  5. entrega bloqueada com saldo; saldo pago, entrega liberada;
 *  6. segundo pedido cancelado com o sinal retido e histórico intacto;
 *  7. dashboard: a receber de pedidos, entregas da semana e caixa;
 *  8. ficha do cliente lista os pedidos.
 */
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync, statSync } from "node:fs";

const EXE = process.env.CHROMIUM_PATH || "/opt/meta-chromium/chrome";
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-pedidos/", import.meta.url).pathname;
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
  const civil = new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  const [year, month, day] = civil.split("-");
  return `${day}/${month}/${year}`;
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

async function bodyLower() {
  return (await bodyText()).toLowerCase();
}

async function gotoView(label) {
  await page.getByRole("button", { name: label, exact: false }).first().click();
  await page.waitForTimeout(1200);
}

// ── 1. Configurações: Pix e mensagem de pedido pronto ───────────────────────
await login("loja@exemplo.com");
await gotoView("Configurações");
await page.getByLabel("Nome da loja (aparece no recibo)").fill("Lojinha da Escola");
await page.getByLabel("Chave Pix da loja").fill("loja@exemplo.com");
const readyTemplate = page.getByLabel(/Mensagem de pedido pronto/);
check("campo da mensagem de pedido pronto existe", (await readyTemplate.count()) === 1);
check(
  "modelo padrão traz os marcadores",
  (await readyTemplate.inputValue()).includes("{pedido}")
);
await page.getByRole("button", { name: "Salvar configurações" }).click();
await page.waitForTimeout(1500);
let body = await bodyText();
check("configurações salvas", body.includes("Configurações do fiado salvas"));
await page.screenshot({ path: `${OUT}01-configuracoes.png` });

// ── 2. Pedido sem sinal: produção bloqueada ─────────────────────────────────
await gotoView("Pedidos da Gráfica");
body = await bodyText();
check("tela de pedidos vazia orienta o primeiro pedido", body.includes("Nenhum pedido ainda"));

await page.getByRole("button", { name: "Novo pedido" }).click();
await page.waitForTimeout(600);
await page.getByLabel("Cliente").selectOption({ label: "Maria Souza" });
await page.getByLabel("Descrição do pedido").fill("20 copos personalizados — aniversário");
await page.getByLabel("Descrição do item 1").fill("Copo personalizado");
await page.getByLabel("Quantidade do item 1").fill("20");
await page.getByLabel("Preço unitário do item 1").fill("10,00");
await page.getByLabel("Entregar até").fill(civilPlus(2));
body = await bodyText();
check("total calculado pelos itens (R$ 200,00)", body.includes("Soma dos itens: R$ 200,00"));
check("sem sinal, o formulário avisa aguardando", body.includes("o pedido fica aguardando"));
await page.screenshot({ path: `${OUT}02-novo-pedido.png` });
await page.getByRole("button", { name: "Criar pedido" }).click();
await page.waitForTimeout(1800);

body = await bodyText();
check("pedido criado como Novo", body.includes("Novo"));
check("saldo total em aberto", body.includes("R$ 200,00 a receber"));
check("selo de entrega próxima aparece", body.includes("Entrega em 2 dias"));
check("aviso de produção após o sinal", body.includes("Produção liberada depois do sinal"));

check(
  "produção sem sinal não é oferecida (bloqueio com aviso)",
  (await page.getByRole("button", { name: "Iniciar produção" }).count()) === 0 &&
    body.includes("Registre o sinal para começar")
);
await page.screenshot({ path: `${OUT}03-producao-bloqueada.png` });

// ── 3. Sinal: recibo em texto e PNG, produção liberada ──────────────────────
await page.getByRole("button", { name: "Registrar sinal" }).click();
await page.waitForTimeout(500);
await page.getByLabel("Valor do sinal (R$)").fill("100,00");
await page.getByRole("button", { name: "Confirmar pagamento" }).click();
await page.waitForTimeout(1800);

body = await bodyText();
check("painel do recibo do sinal exibido", body.includes("Recibo do sinal"));
check("recibo traz o saldo restante", body.includes("Saldo restante do pedido: R$ 100,00"));

const textReceiptHref = await page
  .getByRole("link", { name: "Recibo em texto (WhatsApp)" })
  .getAttribute("href");
const textReceipt = decodeURIComponent(textReceiptHref ?? "");
check("recibo em texto é de sinal", textReceipt.includes("Recibo de sinal"));
check("recibo em texto lista o item", textReceipt.includes("Copo personalizado × 20"));
check("recibo em texto traz o saldo", textReceipt.includes("Saldo restante do pedido: R$"));

const downloadPromise = page.waitForEvent("download", { timeout: 15000 });
await page.getByRole("button", { name: "Recibo em imagem" }).click();
const download = await downloadPromise;
const pngPath = `${OUT}recibo-sinal.png`;
await download.saveAs(pngPath);
const pngHead = readFileSync(pngPath).subarray(0, 4);
check(
  "recibo em imagem PNG gerado",
  statSync(pngPath).size > 1000 && pngHead[0] === 0x89 && pngHead[1] === 0x50
);
await page.screenshot({ path: `${OUT}04-recibo-sinal.png` });
await page.getByRole("button", { name: "Fechar", exact: true }).click();
await page.waitForTimeout(600);

body = await bodyText();
check("sinal libera a produção", body.includes("Em produção"));
check("saldo caiu para R$ 100,00", body.includes("R$ 100,00 a receber"));
check("cartão mostra recebido do total", body.includes("recebido R$ 100,00 de R$ 200,00"));

// ── 4. Pronto: WhatsApp com saldo + Pix, aviso registrado ───────────────────
await page.getByRole("button", { name: "Marcar pronto" }).click();
await page.waitForTimeout(1500);
body = await bodyText();
check("pedido marcado como pronto", body.includes("Pronto"));

const waLink = page.getByRole("link", { name: /Avisar no WhatsApp/ });
const href = await waLink.getAttribute("href");
check("link wa.me com o telefone da cliente", href?.startsWith("https://wa.me/5585999990001?text="), href ?? "");
const decoded = decodeURIComponent(href ?? "");
check("mensagem traz o saldo na retirada", decoded.includes("Saldo a pagar na retirada: R$"));
check("mensagem traz a chave Pix", decoded.includes("Chave Pix para pagamento: loja@exemplo.com"));
check("mensagem traz o pedido", decoded.includes("20 copos personalizados"));

await waLink.click();
await page.waitForTimeout(1500);
body = await bodyText();
check("aviso registrado no pedido", body.includes("Aviso de pedido pronto enviado em"));
await page.screenshot({ path: `${OUT}05-pronto-whatsapp.png` });

// Dashboard no meio do fluxo: entrega da semana e a receber
await gotoView("Dashboard");
let lowerMid = await bodyLower();
check("dashboard lista a entrega desta semana", lowerMid.includes("entregas esta semana") && lowerMid.includes("20 copos personalizados"));
check("dashboard mostra R$ 100,00 a receber de pedidos", lowerMid.includes("a receber de pedidos") && lowerMid.includes("r$ 100,00"));
await page.screenshot({ path: `${OUT}05c-dashboard-semana.png` });
await gotoView("Pedidos da Gráfica");

// ── 5. Entrega bloqueada com saldo; saldo pago libera ───────────────────────
const deliverButton = page.getByRole("button", { name: "Entregar", exact: true });
body = await bodyText();
check("tela mostra quanto falta para entregar", body.includes("Faltam R$ 100,00 para entregar"));
await deliverButton.click();
await page.waitForTimeout(1200);
body = await bodyText();
check(
  "entrega com saldo é recusada com o valor que falta",
  body.includes("a entrega só libera com o valor total recebido") && body.includes("Pronto")
);
await page.screenshot({ path: `${OUT}05b-entrega-bloqueada.png` });

await page.getByRole("button", { name: "Registrar pagamento" }).click();
await page.waitForTimeout(500);
await page.getByLabel("Valor recebido (R$)").fill("100,00");
await page.getByRole("button", { name: "Confirmar pagamento" }).click();
await page.waitForTimeout(1800);
body = await bodyText();
check("recibo do saldo confirma a quitação", body.includes("Pedido quitado."));
await page.getByRole("button", { name: "Fechar", exact: true }).click();
await page.waitForTimeout(600);

await deliverButton.click();
await page.waitForTimeout(1500);
body = await bodyText();
check("pedido entregue", body.includes("Entregue"));
await page.screenshot({ path: `${OUT}06-entregue.png` });

// ── 6. Segundo pedido: cancelado com o sinal retido ─────────────────────────
await page.getByRole("button", { name: "Novo pedido" }).click();
await page.waitForTimeout(600);
await page.getByLabel("Cliente").selectOption({ label: "João Pereira" });
await page.getByLabel("Descrição do pedido").fill("10 canecas personalizadas");
await page.getByLabel("Valor total (R$)").fill("150,00");
await page.getByLabel("Entregar até").fill(civilPlus(5));
await page.getByLabel(/Receber sinal agora/).check();
await page.getByLabel("Valor do sinal (R$)").fill("50,00");
await page.getByRole("button", { name: "Criar pedido" }).click();
await page.waitForTimeout(1800);
body = await bodyText();
check("pedido com sinal na criação já entra em produção", body.includes("Em produção"));
check("saldo do segundo pedido", body.includes("R$ 100,00 a receber"));

await page.getByRole("button", { name: "Cancelar", exact: true }).first().click();
await page.waitForTimeout(1500);
body = await bodyText();
check("pedido cancelado", body.includes("Cancelado"));
check("sinal retido aparece no cartão", body.includes("Cancelado com sinal retido de R$ 50,00"));

const cancelledToggle = page.getByRole("button", { name: /10 canecas personalizadas/ });
await cancelledToggle.click();
await page
  .waitForFunction(
    () =>
      [...document.querySelectorAll("button")].some(
        (b) =>
          b.getAttribute("aria-expanded") === "true" &&
          b.textContent?.includes("10 canecas")
      ),
    undefined,
    { timeout: 8000 }
  )
  .catch(async () => {
    await cancelledToggle.click();
    await page.waitForTimeout(1000);
  });
await page.waitForTimeout(600);
body = await bodyText();
check("detalhe mantém o histórico do sinal", body.includes("R$ 50,00 ·") && body.includes("· sinal"));
check("histórico mostra o saldo depois do sinal", body.includes("Saldo depois: R$ 100,00"));
await page.screenshot({ path: `${OUT}07-cancelado-sinal-retido.png` });

// ── 7. Dashboard: a receber, semana e caixa ─────────────────────────────────
await gotoView("Dashboard");
let lower = await bodyLower();
check("dashboard mostra a receber de pedidos zerado", lower.includes("a receber de pedidos") && lower.includes("r$ 0,00"));
check("nenhuma entrega pendente na semana", lower.includes("nenhuma entrega esta semana"));
check("fila zerada no resumo", lower.includes("0 em produção · 0 prontos · 0 aguardando sinal"));
await page.getByRole("button", { name: /Ver detalhamento/ }).click();
await page.waitForTimeout(800);
body = await bodyText();
check("caixa detalha pedidos recebidos (R$ 250,00)", body.includes("Pedidos recebidos") && body.includes("R$ 250,00"));
await page.screenshot({ path: `${OUT}08-dashboard.png` });

// ── 8. Ficha do cliente mostra os pedidos ───────────────────────────────────
await gotoView("Clientes Fiado");
await page.getByText("Maria Souza").first().click();
await page.waitForTimeout(900);
body = await bodyText();
check("ficha da cliente lista o pedido entregue", body.includes("20 copos personalizados") && body.includes("Entregue"));
lower = await bodyLower();
check("ficha da cliente tem a seção de pedidos", lower.includes("pedidos da gráfica"));
await page.screenshot({ path: `${OUT}09-ficha-cliente.png` });

await browser.close();
if (failures.length > 0) {
  console.log(`\n${failures.length} verificação(ões) falharam:`);
  for (const failure of failures) console.log(`- ${failure}`);
  process.exit(1);
}
console.log("\nTodas as verificações de pedidos passaram.");
