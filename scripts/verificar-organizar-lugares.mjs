/**
 * Verificação de "Organizar lugares" no emulador (dados fictícios).
 * Pré-requisitos: emuladores no ar (projeto loja-formando-futuros),
 * seed de organizar lugares aplicado e `npm run dev` com
 * VITE_FIREBASE_USE_EMULATOR=1.
 *
 * Fluxos conferidos:
 *  1. desktop: página de Organizar lugares com grupos sugeridos;
 *  2. celular: banner no Início, grupos com sugestão, aplicação em
 *     lote + Desfazer, revisão um por um e progresso;
 *  3. organizar tudo: "Tudo organizado" com saldos por lugar;
 *  4. números: Saldo em caixa igual antes/depois; documento do
 *     fechamento de 10/11/2026 idêntico; regra "pix" guardada;
 *     lançamento de dia fechado classificado.
 */
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  signInWithEmailAndPassword,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
} from "firebase/firestore";

const EXE =
  process.env.CHROMIUM_PATH ||
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell`;
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-organizar-lugares/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const seed = JSON.parse(readFileSync("/tmp/organizar-seed.json", "utf8"));

const failures = [];
function check(name, condition, detail = "") {
  if (condition) {
    console.log(`✓ ${name}`);
  } else {
    console.log(`✗ ${name} ${detail}`);
    failures.push(name);
  }
}

// ── Leitura direta do Firestore (antes/depois) ────────────────────────
const fbApp = initializeApp({
  apiKey: "dummy-api-key",
  authDomain: "loja-formando-futuros.firebaseapp.com",
  projectId: "loja-formando-futuros",
});
const fbAuth = getAuth(fbApp);
connectAuthEmulator(fbAuth, "http://127.0.0.1:9099", { disableWarnings: true });
const fbDb = getFirestore(fbApp);
connectFirestoreEmulator(fbDb, "127.0.0.1", 8080);
await signInWithEmailAndPassword(fbAuth, seed.email, "senha123");

async function readDoc(collectionName, id) {
  const snap = await getDoc(doc(fbDb, collectionName, id));
  return snap.exists() ? snap.data() : null;
}

const closingBefore = await readDoc("cashClosings", seed.closingId);
check("fechamento de 10/11 existe antes", closingBefore !== null);

// ── Navegador ─────────────────────────────────────────────────────────
const browser = await chromium.launch({ executablePath: EXE });

async function login(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.getByLabel("E-mail").fill(seed.email);
  await page.locator("#auth-password").fill("senha123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForSelector("text=/Saldo em caixa/i", { timeout: 20000 });
  await page.waitForTimeout(2000);
}

function parseCurrency(text) {
  const match = text.replace(/ /g, " ").match(/(-|−)?\s*R\$\s*([\d.]+),(\d{2})/);
  if (!match) return null;
  const value = Number(match[2].replace(/\./g, "")) * 100 + Number(match[3]);
  return match[1] ? -value : value;
}

async function saldoEmCaixa(page) {
  const hero = page.locator("section[aria-label='Saldo em caixa']");
  const text = await hero.innerText();
  return parseCurrency(text);
}

async function progressText(page) {
  const box = page.locator("section[aria-label='Organizar lugares']");
  return (await box.innerText()).replace(/\s+/g, " ");
}

// ── Desktop: página com grupos ────────────────────────────────────────
{
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
  });
  const page = await context.newPage();
  await login(page);
  await page.evaluate(() => {
    window.location.hash = "#/organizar-lugares";
  });
  await page.waitForSelector("text=/Grupos sugeridos/i", { timeout: 15000 });
  await page.waitForTimeout(1200);
  const text = await progressText(page);
  check("desktop: progresso visível", /organizad/i.test(text), text.slice(0, 120));
  await page.screenshot({ path: `${OUT}grupos-desktop.png`, fullPage: true });
  await context.close();
}

// ── Celular: fluxo completo ───────────────────────────────────────────
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await login(page);

  const saldoBefore = await saldoEmCaixa(page);
  console.log(`Saldo em caixa antes: ${saldoBefore}`);

  // Banner no Início (seção "Onde está o dinheiro").
  const banner = page.getByRole("button", { name: /Organizar lugares:/ });
  await banner.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}banner-inicio-mobile.png` });
  check("banner visível no Início", await banner.isVisible());

  await banner.click();
  await page.waitForSelector("text=/Grupos sugeridos/i", { timeout: 15000 });
  await page.waitForTimeout(1000);
  const progressStart = await progressText(page);
  check("progresso inicial", /Faltam/.test(progressStart), progressStart.slice(0, 160));
  await page.screenshot({ path: `${OUT}grupos-mobile.png`, fullPage: true });

  // Aplica o grupo Pix → Conta, desfaz e reaplica.
  const pixButton = page.getByRole("button", {
    name: /Colocar em Conta: Descrição menciona “pix”/,
  });
  await pixButton.scrollIntoViewIfNeeded();
  await pixButton.click();
  await page.waitForSelector("text=/foram para Conta|foi para Conta/i", { timeout: 15000 });
  await page.waitForTimeout(800);
  const undoButton = page.getByRole("button", { name: "Desfazer", exact: true });
  check("Desfazer visível após aplicar em lote", await undoButton.isVisible());
  await page.screenshot({ path: `${OUT}desfazer-mobile.png` });

  await undoButton.click();
  await page.waitForSelector("text=/voltei como estava/i", { timeout: 15000 });
  await page.waitForTimeout(800);
  const progressAfterUndo = await progressText(page);
  check(
    "desfazer devolve o progresso inicial",
    progressAfterUndo.includes("Faltam") &&
      progressAfterUndo.match(/Faltam (\d+)/)?.[1] ===
        progressStart.match(/Faltam (\d+)/)?.[1],
    progressAfterUndo.slice(0, 160)
  );

  await page
    .getByRole("button", { name: /Colocar em Conta: Descrição menciona “pix”/ })
    .click();
  await page.waitForSelector("text=/foram para Conta|foi para Conta/i", { timeout: 15000 });
  await page.waitForTimeout(800);

  // Revisão um por um: classifica o primeiro lançamento da lista.
  const oneByOne = page.locator("section[aria-label='Um por um']");
  await oneByOne.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}um-por-um-mobile.png` });
  const firstRowButton = oneByOne
    .getByRole("button", { name: /Colocar em Gaveta:/ })
    .first();
  await firstRowButton.click();
  await page.waitForSelector("text=/foi para Gaveta/i", { timeout: 15000 });
  await page.waitForTimeout(800);

  // Organiza tudo: grupos restantes e depois um por um.
  for (let iteration = 0; iteration < 400; iteration += 1) {
    const done = await page
      .locator("section[aria-label='Tudo organizado']")
      .isVisible()
      .catch(() => false);
    if (done) break;

    // Abre grupos recolhidos para alcançar os botões.
    const collapsed = page.locator(
      "section[aria-label='Grupos sugeridos'] button[aria-expanded='false']"
    );
    if ((await collapsed.count()) > 0) {
      await collapsed.first().click();
      await page.waitForTimeout(250);
      continue;
    }

    const groupButton = page
      .locator("section[aria-label='Grupos sugeridos']")
      .getByRole("button", { name: /Colocar em (Gaveta|Conta|Maquininha):/ })
      .first();
    const rowButton = page
      .locator("section[aria-label='Um por um']")
      .getByRole("button", { name: /Colocar em (Gaveta|Conta|Maquininha):/ })
      .first();

    const before = await progressText(page);
    if ((await groupButton.count()) > 0) {
      await groupButton.scrollIntoViewIfNeeded();
      await groupButton.click();
    } else if ((await rowButton.count()) > 0) {
      await rowButton.scrollIntoViewIfNeeded();
      await rowButton.click();
    } else {
      break;
    }
    await page
      .waitForFunction(
        (previous) => {
          const el = document.querySelector(
            "section[aria-label='Organizar lugares']"
          );
          return (
            el &&
            el.textContent.replace(/\s+/g, " ") !== previous
          );
        },
        before,
        { timeout: 15000 }
      )
      .catch(() => undefined);
    await page.waitForTimeout(300);
  }

  await page.waitForSelector("section[aria-label='Tudo organizado']", {
    timeout: 20000,
  });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}tudo-organizado-mobile.png`, fullPage: true });
  check("estado final 'Tudo organizado'", true);

  const doneText = await page
    .locator("section[aria-label='Tudo organizado']")
    .innerText();
  check(
    "saldos por lugar no estado final",
    /Gaveta/.test(doneText) && /Conta/.test(doneText) && /Maquininha/.test(doneText)
  );

  // Volta ao Início: saldo total igual, banner sumiu.
  await page.evaluate(() => {
    window.location.hash = "#/inicio";
  });
  await page.waitForSelector("text=/Saldo em caixa/i", { timeout: 15000 });
  await page.waitForTimeout(1500);
  const saldoAfter = await saldoEmCaixa(page);
  console.log(`Saldo em caixa depois: ${saldoAfter}`);
  check(
    "Saldo em caixa igual antes/depois",
    saldoBefore !== null && saldoAfter === saldoBefore,
    `antes=${saldoBefore} depois=${saldoAfter}`
  );
  const bannerAfter = page.getByRole("button", { name: /Organizar lugares:/ });
  check("banner some depois de organizar tudo", (await bannerAfter.count()) === 0);
  await page.screenshot({ path: `${OUT}inicio-depois-mobile.png` });

  await context.close();
}

await browser.close();

// ── Conferências no Firestore ─────────────────────────────────────────
const closingAfter = await readDoc("cashClosings", seed.closingId);
check(
  "documento do fechamento idêntico depois de organizar",
  JSON.stringify(closingAfter) === JSON.stringify(closingBefore)
);

const settingsAfter = await readDoc("settings", seed.uid);
const rules = settingsAfter?.placeRules ?? [];
check(
  "regra futura 'pix' → Conta guardada",
  rules.some((rule) => rule.keyword === "pix" && rule.place === "conta"),
  JSON.stringify(rules)
);

// Lançamento do dia fechado classificado (o "Cliente pagou no pix" de 10/11).
const { collection, getDocs, query, where } = await import("firebase/firestore");
const closedDaySnap = await getDocs(
  query(
    collection(fbDb, "transactions"),
    where("userId", "==", seed.uid),
    where("date", "==", seed.closedDay)
  )
);
const closedDayClassified = closedDaySnap.docs
  .map((d) => d.data())
  .filter((t) => t.moneyPlace);
check(
  "lançamentos do dia fechado classificados",
  closedDayClassified.length >= 2,
  `classificados=${closedDayClassified.length} de ${closedDaySnap.size}`
);

console.log(
  failures.length === 0
    ? "\nTodas as verificações passaram."
    : `\nFalhas: ${failures.join("; ")}`
);
process.exit(failures.length === 0 ? 0 : 1);
