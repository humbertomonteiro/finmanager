export type ChargeTemplateKind = "gentle" | "overdue";

export interface FiadoChargeProps {
  id?: string;
  userId?: string;
  customerId?: string;
  customerName: string;
  /** Instante em que a cobrança foi aberta no WhatsApp (ISO). */
  sentAt: string;
  templateKind: ChargeTemplateKind;
  totalCents: number;
  /** Vencimento mais próximo cobrado (AAAA-MM-DD). */
  dueDate?: string;
  phone?: string;
}

/** Registro de cobrança enviada, para não cobrar duas vezes sem perceber. */
export class FiadoCharge {
  private readonly props: FiadoChargeProps;

  constructor(props: FiadoChargeProps) {
    this.props = { ...props };
    if (!props.customerName || props.customerName.trim().length < 2) {
      throw new Error("Nome do cliente é obrigatório na cobrança.");
    }
    if (!Number.isSafeInteger(props.totalCents) || props.totalCents < 0) {
      throw new Error("Total da cobrança inválido.");
    }
    if (Number.isNaN(new Date(props.sentAt).getTime())) {
      throw new Error("Data da cobrança inválida.");
    }
  }

  get id() { return this.props.id; }
  get userId() { return this.props.userId; }
  get customerId() { return this.props.customerId; }
  get customerName() { return this.props.customerName; }
  get sentAt() { return this.props.sentAt; }
  get templateKind() { return this.props.templateKind; }
  get totalCents() { return this.props.totalCents; }
  get dueDate() { return this.props.dueDate; }
  get phone() { return this.props.phone; }

  public toDTO(): FiadoChargeProps {
    return { ...this.props };
  }
}
