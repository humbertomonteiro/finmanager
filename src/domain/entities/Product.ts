import { legacyMoneyToCents } from "../money";

export interface ProductProps {
  id?: string;
  userId?: string;
  name: string;
  code: number;
  /** Preço de custo em centavos inteiros. */
  costPriceCents: number;
  /** Preço de venda em centavos inteiros. */
  salePriceCents: number;
  lastSalePriceCents?: number;
  supplier: string | null;
  description?: string;
  stock?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

/** Entrada tolerante: aceita campos legados em reais e normaliza para centavos. */
export interface ProductInput extends Omit<ProductProps, "costPriceCents" | "salePriceCents"> {
  costPriceCents?: number;
  salePriceCents?: number;
  costPrice?: number;
  salePrice?: number;
  lastSalePrice?: number;
}

function resolveCents(cents: number | undefined, legacy: number | undefined, field: string): number {
  if (typeof cents === "number") return cents;
  if (typeof legacy === "number") return legacyMoneyToCents(legacy);
  throw new Error(`O campo ${field} é obrigatório.`);
}

export class Product {
  private readonly props: ProductProps;

  constructor(input: ProductInput) {
    const costPriceCents = resolveCents(input.costPriceCents, input.costPrice, "preço de custo");
    const salePriceCents = resolveCents(input.salePriceCents, input.salePrice, "preço de venda");
    const lastSalePriceCents =
      typeof input.lastSalePriceCents === "number"
        ? input.lastSalePriceCents
        : typeof input.lastSalePrice === "number"
          ? legacyMoneyToCents(input.lastSalePrice)
          : undefined;

    this.props = {
      id: input.id,
      userId: input.userId,
      name: input.name,
      code: input.code || this.generateCode(),
      costPriceCents,
      salePriceCents,
      lastSalePriceCents,
      supplier: input.supplier || "Desconhecido",
      description: input.description,
      stock: input.stock ?? 0,
      createdAt: input.createdAt || new Date(),
      updatedAt: input.updatedAt || new Date(),
    };

    this.validate();
  }

  private validate() {
    if (!this.props.name || this.props.name.trim().length < 2) {
      throw new Error("O nome do produto precisa ter ao menos 2 caracteres.");
    }
    if (!Number.isSafeInteger(this.props.costPriceCents) || this.props.costPriceCents <= 0) {
      throw new Error("O preço de custo precisa ser maior que zero.");
    }
    if (!Number.isSafeInteger(this.props.salePriceCents) || this.props.salePriceCents <= 0) {
      throw new Error("O preço de venda precisa ser maior que zero.");
    }
    if (this.props.salePriceCents < this.props.costPriceCents) {
      throw new Error("O preço de venda não pode ser menor que o preço de custo.");
    }
    if (
      this.props.lastSalePriceCents !== undefined &&
      (!Number.isSafeInteger(this.props.lastSalePriceCents) || this.props.lastSalePriceCents < 0)
    ) {
      throw new Error("O preço de venda anterior é inválido.");
    }
    if (!Number.isSafeInteger(this.props.stock) || (this.props.stock ?? 0) < 0) {
      throw new Error("O estoque não pode ser negativo.");
    }
    if (!Number.isSafeInteger(this.props.code) || this.props.code < 0) {
      throw new Error("O código do produto é inválido.");
    }
  }

  private generateCode() {
    const randomNum = Math.floor(Math.random() * 100000) + 1;
    const formattedCode = randomNum.toString().padStart(6, "0");
    return parseInt(formattedCode, 10);
  }

  public updateStock(amount: number, type: "purchase" | "sale") {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("A quantidade precisa ser um número inteiro maior ou igual a zero.");
    }
    if (type === "purchase") {
      this.props.stock = (this.props.stock || 0) + amount;
    } else {
      const currentStock = this.props.stock || 0;
      if (currentStock < amount) {
        throw new Error(
          `Estoque insuficiente para "${this.props.name}": disponível ${currentStock}, solicitado ${amount}.`
        );
      }
      this.props.stock = currentStock - amount;
    }
    this.props.updatedAt = new Date();
  }

  // Método para ajuste manual de estoque (usado em ajustes e resets)
  public setStock(newStock: number) {
    if (!Number.isSafeInteger(newStock) || newStock < 0) {
      throw new Error("O estoque não pode ser negativo.");
    }
    this.props.stock = newStock;
    this.props.updatedAt = new Date();
  }

  public changeSalePrice(newPriceCents: number) {
    if (!Number.isSafeInteger(newPriceCents) || newPriceCents <= 0) {
      throw new Error("O preço de venda precisa ser maior que zero.");
    }
    if (newPriceCents < this.props.costPriceCents) {
      throw new Error("O preço de venda não pode ser menor que o preço de custo.");
    }
    this.props.lastSalePriceCents = this.props.salePriceCents;
    this.props.salePriceCents = newPriceCents;
    this.props.updatedAt = new Date();
  }

  public changePrices(costPriceCents: number, salePriceCents: number) {
    if (!Number.isSafeInteger(costPriceCents) || costPriceCents <= 0) {
      throw new Error("O preço de custo precisa ser maior que zero.");
    }
    if (!Number.isSafeInteger(salePriceCents) || salePriceCents <= 0) {
      throw new Error("O preço de venda precisa ser maior que zero.");
    }
    if (salePriceCents < costPriceCents) {
      throw new Error("O preço de venda não pode ser menor que o preço de custo.");
    }
    if (salePriceCents !== this.props.salePriceCents) {
      this.props.lastSalePriceCents = this.props.salePriceCents;
    }
    this.props.costPriceCents = costPriceCents;
    this.props.salePriceCents = salePriceCents;
    this.props.updatedAt = new Date();
  }

  get id() {
    return this.props.id;
  }
  get userId() {
    return this.props.userId;
  }
  get name() {
    return this.props.name;
  }
  get code() {
    return this.props.code;
  }
  get costPriceCents() {
    return this.props.costPriceCents;
  }
  get salePriceCents() {
    return this.props.salePriceCents;
  }
  get lastSalePriceCents() {
    return this.props.lastSalePriceCents;
  }
  get description() {
    return this.props.description;
  }
  get stock() {
    return this.props.stock;
  }
  get supplier() {
    return this.props.supplier;
  }
  get createdAt() {
    return this.props.createdAt;
  }
  get updateAt() {
    return this.props.updatedAt;
  }
  get updatedAt() {
    return this.props.updatedAt;
  }

  public toDTO(): ProductProps {
    return { ...this.props };
  }
}
