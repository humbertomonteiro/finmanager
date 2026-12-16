import { formatCivilDate } from "../../domain/civilDate";
import { PAYMENT_METHOD_LABELS } from "../../domain/entities/Transaction";
import { formatMoneyCents } from "../../domain/money";
import { receiptFileName, type ReceiptData } from "../../domain/services/receipt";

/**
 * Recibo em imagem (PNG desenhado em canvas, sem dependência nova):
 * no celular, a folha de compartilhamento manda direto para o WhatsApp;
 * no computador, baixa o arquivo para anexar. É a rota mais robusta
 * para um SPA Vite sem biblioteca de PDF.
 */

const WIDTH = 720;
const SCALE = 2;
const PADDING = 48;
const LINE_HEIGHT = 34;

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

interface DrawLine {
  text: string;
  bold?: boolean;
  size?: number;
  align?: "left" | "center" | "right";
  gapBefore?: number;
}

function receiptLines(data: ReceiptData): DrawLine[] {
  const lines: DrawLine[] = [];
  if (data.shopName?.trim()) {
    lines.push({ text: data.shopName.trim(), bold: true, size: 30, align: "center" });
  }
  lines.push({ text: data.title, bold: true, size: 26, align: "center", gapBefore: 6 });
  lines.push({ text: formatCivilDate(data.dateCivil), size: 20, align: "center", gapBefore: 4 });
  if (data.customerName?.trim()) {
    lines.push({ text: `Cliente: ${data.customerName.trim()}`, size: 22, gapBefore: 18 });
  }
  lines.push({
    text: `Valor recebido: ${formatMoneyCents(data.amountCents)}`,
    bold: true,
    size: 26,
    gapBefore: 10,
  });
  lines.push({
    text: `Forma de pagamento: ${PAYMENT_METHOD_LABELS[data.paymentMethod]}`,
    size: 22,
    gapBefore: 4,
  });
  if (data.lines.length > 0) {
    lines.push({ text: "Referente a:", bold: true, size: 22, gapBefore: 18 });
    for (const line of data.lines) {
      lines.push({
        text:
          line.amountCents !== undefined
            ? `• ${line.label} — ${formatMoneyCents(line.amountCents)}`
            : `• ${line.label}`,
        size: 21,
        gapBefore: 4,
      });
    }
  }
  if (data.remainingCents !== undefined) {
    lines.push({
      text:
        data.remainingCents > 0
          ? `${data.remainingLabel ?? "Saldo restante"}: ${formatMoneyCents(data.remainingCents)}`
          : "Conta quitada. Obrigado!",
      bold: true,
      size: 22,
      gapBefore: 18,
    });
  } else {
    lines.push({ text: "Obrigado!", size: 22, gapBefore: 18 });
  }
  return lines;
}

export async function buildReceiptPng(data: ReceiptData): Promise<Blob> {
  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) throw new Error("Não foi possível gerar a imagem do recibo.");

  const maxWidth = WIDTH - PADDING * 2;
  const wrapped: DrawLine[] = [];
  for (const line of receiptLines(data)) {
    const size = line.size ?? 22;
    measureCtx.font = `${line.bold ? "700" : "400"} ${size}px Arial, sans-serif`;
    const parts = wrapText(measureCtx, line.text, maxWidth);
    parts.forEach((part, index) => {
      wrapped.push({ ...line, text: part, gapBefore: index === 0 ? line.gapBefore : 0 });
    });
  }

  const contentHeight = wrapped.reduce(
    (sum, line) => sum + LINE_HEIGHT + (line.gapBefore ?? 0),
    0
  );
  const height = contentHeight + PADDING * 2;

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível gerar a imagem do recibo.");
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.strokeStyle = "#d9dee7";
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, WIDTH - 20, height - 20);

  let y = PADDING;
  for (const line of wrapped) {
    y += line.gapBefore ?? 0;
    const size = line.size ?? 22;
    ctx.font = `${line.bold ? "700" : "400"} ${size}px Arial, sans-serif`;
    ctx.fillStyle = "#17202e";
    ctx.textAlign = line.align ?? "left";
    const x =
      line.align === "center"
        ? WIDTH / 2
        : line.align === "right"
          ? WIDTH - PADDING
          : PADDING;
    ctx.fillText(line.text, x, y + size);
    y += LINE_HEIGHT;
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Não foi possível gerar a imagem do recibo."));
    }, "image/png");
  });
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Compartilha o recibo em imagem (folha do sistema → WhatsApp) quando
 * o aparelho suporta; senão, baixa o PNG. Retorna como foi entregue.
 */
export async function shareReceiptImage(
  data: ReceiptData
): Promise<"shared" | "downloaded"> {
  const blob = await buildReceiptPng(data);
  const fileName = receiptFileName(data);
  const file = new File([blob], fileName, { type: "image/png" });
  const nav = navigator as Navigator & {
    canShare?: (shareData: { files: File[] }) => boolean;
    share?: (shareData: { files: File[]; title?: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    await nav.share({ files: [file], title: data.title });
    return "shared";
  }
  downloadBlob(blob, fileName);
  return "downloaded";
}
