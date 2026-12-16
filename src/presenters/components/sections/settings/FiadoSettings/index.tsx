import React, { useEffect, useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import {
  DEFAULT_GENTLE_TEMPLATE,
  DEFAULT_ORDER_READY_TEMPLATE,
  DEFAULT_OVERDUE_TEMPLATE,
  normalizeShopSettings,
} from "../../../../../domain/entities/ShopSettings";
import { useSettings } from "../../../../contexts/SettingsContext";
import styles from "./fiadoSettings.module.css";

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
    <section className={styles.card} aria-labelledby="fiado-settings-title">
      <h2 id="fiado-settings-title" className={styles.title}>
        Fiado e WhatsApp
      </h2>
      <p className={styles.desc}>
        A chave Pix entra sempre na mensagem de cobrança. O acréscimo vale
        para fiados novos (lojinha e gráfica); fiados já lançados mantêm o
        percentual da época.
      </p>
      <form onSubmit={handleSave} className={styles.form}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="shop-name">
            Nome da loja (aparece no recibo)
          </label>
          <input
            id="shop-name"
            className={styles.input}
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="Ex.: Lojinha da Escola"
            maxLength={120}
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="pix-key">
            Chave Pix da loja
          </label>
          <input
            id="pix-key"
            className={styles.input}
            value={pixKey}
            onChange={(e) => setPixKey(e.target.value)}
            placeholder="E-mail, telefone, CPF/CNPJ ou chave aleatória"
            maxLength={200}
          />
          {!pixKey.trim() && (
            <p className={styles.hint}>
              Sem chave Pix, a cobrança sai sem a linha do Pix. Cadastre para
              facilitar o pagamento.
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="fiado-markup">
            Acréscimo do fiado (%)
          </label>
          <input
            id="fiado-markup"
            className={styles.input}
            value={markupPercent}
            onChange={(e) => setMarkupPercent(e.target.value)}
            inputMode="decimal"
            placeholder="10"
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="gentle-template">
            Mensagem de lembrete (antes do vencimento)
          </label>
          <textarea
            id="gentle-template"
            className={styles.textarea}
            value={gentleTemplate}
            onChange={(e) => setGentleTemplate(e.target.value)}
            rows={6}
            maxLength={2000}
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="overdue-template">
            Mensagem de cobrança (atrasado)
          </label>
          <textarea
            id="overdue-template"
            className={styles.textarea}
            value={overdueTemplate}
            onChange={(e) => setOverdueTemplate(e.target.value)}
            rows={6}
            maxLength={2000}
          />
        </div>
        <p className={styles.hint}>
          Marcadores que o sistema troca sozinho: {"{nome}"} (primeiro nome),{" "}
          {"{itens}"} (compras em aberto), {"{total}"}, {"{vencimento}"} e{" "}
          {"{pix}"} (linha com a chave Pix).
        </p>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="order-ready-template">
            Mensagem de pedido pronto (gráfica)
          </label>
          <textarea
            id="order-ready-template"
            className={styles.textarea}
            value={orderReadyTemplate}
            onChange={(e) => setOrderReadyTemplate(e.target.value)}
            rows={5}
            maxLength={2000}
          />
        </div>
        <p className={styles.hint}>
          Marcadores do pedido pronto: {"{nome}"}, {"{pedido}"} (descrição do
          pedido), {"{saldo}"} (valor a pagar na retirada, ou o aviso de que
          está tudo pago) e {"{pix}"} (chave Pix, só quando há saldo).
        </p>
        <div className={styles.actions}>
          <button type="submit" className={styles.btnPrimary} disabled={saving}>
            {saving ? "Salvando…" : "Salvar configurações"}
          </button>
          <button
            type="button"
            className={styles.btnSecondary}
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
            className={`${styles.feedback} ${feedback.ok ? styles.feedbackOk : styles.feedbackError}`}
            role="status"
          >
            {feedback.message}
          </p>
        )}
      </form>
    </section>
  );
};
