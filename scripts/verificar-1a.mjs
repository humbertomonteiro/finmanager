/**
 * Verificação visual da Etapa 1A no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar, seed aplicado e `npm run dev` com
 * VITE_FIREBASE_USE_EMULATOR=1 na porta 5173.
 * Captura: login (mobile/desktop), app logado (mobile/desktop) e
 * Configurações com backup (desktop).
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const EXE = process.env.CHROMIUM_PATH || "/opt/meta-chromium/chrome";
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-1a/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: EXE });

async function shot(name, viewport, actions) {
  const page = await browser.newPage({ viewport });
  await page.goto(BASE, { waitUntil: "networkidle" });
  if (actions) await actions(page);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}${name}` });
  console.log(`screenshot: ${name}`);
  return page;
}

const login = async (page) => {
  await page.getByLabel("E-mail").fill("loja@exemplo.com");
  await page.getByLabel("Senha").fill("senha123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForSelector("text=Dashboard", { timeout: 15000 });
  await page.waitForTimeout(1200);
};

await shot("01-login-mobile.png", { width: 390, height: 844 });
await shot("02-login-desktop.png", { width: 1366, height: 768 });
await shot("03-app-mobile.png", { width: 390, height: 844 }, login);
const page = await shot("04-app-desktop.png", { width: 1366, height: 768 }, login);

// Configurações (backup) no desktop
await page.getByRole("button", { name: "Configurações" }).click();
await page.waitForSelector("text=Backup dos dados", { timeout: 10000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}05-configuracoes-backup.png` });
console.log("screenshot: 05-configuracoes-backup.png");

// Exportação gera download
const [download] = await Promise.all([
  page.waitForEvent("download", { timeout: 10000 }),
  page.getByRole("button", { name: "Baixar backup" }).click(),
]);
console.log(`download do backup: ${download.suggestedFilename()}`);

await browser.close();
console.log("Verificação visual concluída.");
