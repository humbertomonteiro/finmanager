import React, { useEffect, useMemo, useState } from "react";
import { FaWhatsapp } from "react-icons/fa6";
import { errorMessage } from "../../../../../utils/errorMessage";
import {
  DEFAULT_GENTLE_TEMPLATE,
  DEFAULT_ORDER_READY_TEMPLATE,
  DEFAULT_OVERDUE_TEMPLATE,
  normalizeShopSettings,
} from "../../../../../domain/entities/ShopSettings";
import {
  renderChargeTemplate,
  renderOrderReadyTemplate,
} from "../../../../../domain/services/whatsapp";
import { useSettings } from "../../../../contexts/SettingsContext";
import styles from "./fiadoSettings.module.css";

const EXAMPLE_PIX = "loja@exemplo.com.br";

const MessagePreview: React.FC<{ title: string; text: string }> = ({
  title,
  text,
}) => (
  <div className={styles.preview} aria-label={title}>
    <div className={styles.previewTitle}>
      <FaWhatsapp aria-hidden /> {title}
    </div>
    <p className={styles.previewText}>{text}</p>
    <span className={styles.previewNote}>
      Prévia com dados de exemplo — o cliente recebe com os dados reais.
    </span>
  </div>
);

export const FiadoSettings: React.FC = () => {
  const { settings, settingsLoaded, saveSettings } = useSettings();
  const [shopName, setShopName] = useState("");
  const [pixKey, setPixKey] = useState("");
  const [markupPercent, setMarkupPercent] = useState("10");
  const [gentleTemplate, setGentleTemplate] = useState(DEFAULT_GENTLE_TEMPLATE);
  const [overdueTemplate, setOverdueTemplate] = useState(DEFAULT_OVERDUE_TEMPLATE);
  const [orderReadyTemplate, setOrderReadyTemplate] = useState(DEFAULT_ORDER_READY_TEMPLATE);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (!settingsLoaded) return;
    setShopName(settings.shopName);
    setPixKey(settings.pixKey);
    setMarkupPercent(String(settings.creditMarkupPercentage).replace(".", ","));
    setGentleTemplate(settings.gentleTemplate);
    setOverdueTemplate(settings.overdueTemplate);
    setOrderReadyTemplate(settings.orderReadyTemplate);
  }, [settings, settingsLoaded]);

  const examplePixLine = `Chave Pix para pagamento: ${pixKey.trim() || EXAMPLE_PIX}`;

  const gentlePreview = useMemo(
    () =>
      renderChargeTemplate(gentleTemplate, {
        nome: "Maria",
        itens: "- Caderno pautado — R$ 18,00 (venda em 10/12/2026, vence 20/12/2026)",
        total: "R$ 18,00",
        vencimento: "20/12/2026",
        pix: examplePixLine,
      }),
    [gentleTemplate, examplePixLine]
  );
  const overduePreview = useMemo(
    () =>
      renderChargeTemplate(overdueTemplate, {
        nome: "Maria",
        itens: "- Caderno pautado — R$ 18,00 (venda em 10/12/2026, vence 15/12/2026)",
        total: "R$ 18,00",
        vencimento: "15/12/2026",
        pix: examplePixLine,
      }),
    [overdueTemplate, examplePixLine]
  );
  const orderReadyPreview = useMemo(
    () =>
      renderOrderReadyTemplate(orderReadyTemplate, {
        nome: "Maria",
        pedido: "100 panfletos A5",
        saldo: "Saldo a pagar na retirada: R$ 40,00",
        pix: examplePixLine,
      }),
    [orderReadyTemplate, examplePixLine]
  );

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const percent = Number(markupPercent.replace(",", "."));
      if (!Number.isFinite(percent)) {
        throw new Error("Informe o acréscimo do fiado em %, ex.: 10.");
      }
      await saveSettings(
        normalizeShopSettings({
          shopName,
          pixKey,
          creditMarkupPercentage: percent,
          gentleTemplate,
          overdueTemplate,
          orderReadyTemplate,
        })
      );
      setFeedback({ message: "Configurações do fiado salvas.", ok: true });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="config-fiado" className={styles.card} aria-labelledby="fiado-settings-title">
      <h2 id="fiado-settings-title" className={styles.title}>
        Fiado e WhatsApp
      </h2>
      <p className={styles.desc}>
        A chave Pix entra sempre na mensagem de cobrança. O acréscimo vale
        para fiados novos (lojinha e gráfica); fiados já lançados mantêm o
        percentual da época.
      </p>
      <form onSubmit={handleSave} className={styles.form}>
        <div className={styles.twoCols}>
          <div>
            <label className="fm-field-label" htmlFor="shop-name">
              Nome da loja (aparece no recibo)
            </label>
            <input
              id="shop-name"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="Ex.: Lojinha da Escola"
              maxLength={120}
            />
          </div>
          <div>
            <label className="fm-field-label" htmlFor="pix-key">
              Chave Pix da loja
            </label>
            <input
              id="pix-key"
              value={pixKey}
              onChange={(e) => setPixKey(e.target.value)}
              placeholder="E-mail, telefone, CPF/CNPJ ou chave aleatória"
              maxLength={200}
            />
            {!pixKey.trim() && (
              <p className="fm-hint">
                Sem chave Pix, a cobrança sai sem a linha do Pix. Cadastre
                para facilitar o pagamento.
              </p>
            )}
          </div>
        </div>
        <div className={styles.markupField}>
          <label className="fm-field-label" htmlFor="fiado-markup">
            Acréscimo do fiado (%)
          </label>
          <input
            id="fiado-markup"
            value={markupPercent}
            onChange={(e) => setMarkupPercent(e.target.value)}
            inputMode="decimal"
            placeholder="10"
          />
        </div>

        <div className={styles.templateBlock}>
          <div className={styles.templateEditor}>
            <label className="fm-field-label" htmlFor="gentle-template">
              Mensagem de lembrete (antes do vencimento)
            </label>
            <textarea
              id="gentle-template"
              value={gentleTemplate}
              onChange={(e) => setGentleTemplate(e.target.value)}
              rows={6}
              maxLength={2000}
            />
          </div>
          <MessagePreview title="Prévia do lembrete" text={gentlePreview} />
        </div>

        <div className={styles.templateBlock}>
          <div className={styles.templateEditor}>
            <label className="fm-field-label" htmlFor="overdue-template">
              Mensagem de cobrança (atrasado)
            </label>
            <textarea
              id="overdue-template"
              value={overdueTemplate}
              onChange={(e) => setOverdueTemplate(e.target.value)}
              rows={6}
              maxLength={2000}
            />
          </div>
          <MessagePreview title="Prévia da cobrança" text={overduePreview} />
        </div>

        <p className={styles.markers}>
          Marcadores que o sistema troca sozinho: <code>{"{nome}"}</code>{" "}
          (primeiro nome), <code>{"{itens}"}</code> (compras em aberto),{" "}
          <code>{"{total}"}</code>, <code>{"{vencimento}"}</code> e{" "}
          <code>{"{pix}"}</code> (linha com a chave Pix).
        </p>

        <div className={styles.templateBlock}>
          <div className={styles.templateEditor}>
            <label className="fm-field-label" htmlFor="order-ready-template">
              Mensagem de pedido pronto (gráfica)
            </label>
            <textarea
              id="order-ready-template"
              value={orderReadyTemplate}
              onChange={(e) => setOrderReadyTemplate(e.target.value)}
              rows={5}
              maxLength={2000}
            />
          </div>
          <MessagePreview title="Prévia do pedido pronto" text={orderReadyPreview} />
        </div>

        <p className={styles.markers}>
          Marcadores do pedido pronto: <code>{"{nome}"}</code>,{" "}
          <code>{"{pedido}"}</code> (descrição do pedido),{" "}
          <code>{"{saldo}"}</code> (valor a pagar na retirada, ou o aviso de
          que está tudo pago) e <code>{"{pix}"}</code> (chave Pix, só quando
          há saldo).
        </p>

        <div className="fm-actions">
          <button type="submit" className="fm-btn fm-btn-primary" disabled={saving}>
            {saving ? "Salvando…" : "Salvar configurações"}
          </button>
          <button
            type="button"
            className="fm-btn fm-btn-secondary"
            disabled={saving}
            onClick={() => {
              setGentleTemplate(DEFAULT_GENTLE_TEMPLATE);
              setOverdueTemplate(DEFAULT_OVERDUE_TEMPLATE);
              setOrderReadyTemplate(DEFAULT_ORDER_READY_TEMPLATE);
            }}
          >
            Restaurar mensagens padrão
          </button>
        </div>
        {feedback && (
          <p
            className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
            role="status"
          >
            {feedback.message}
          </p>
        )}
      </form>
    </section>
  );
};
