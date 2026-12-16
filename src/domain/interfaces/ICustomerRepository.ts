import { Customer } from "../entities/Customer";

export interface ICustomerRepository {
  save(customer: Customer): Promise<string>;
  getById(id: string): Promise<Customer | null>;
  getAll(): Promise<Customer[]>;
  /** Leitura do cache local (0 leituras de servidor); vazia se o cache ainda não sincronizou. */
  getAllFromCache(): Promise<Customer[]>;
  /** Listener em tempo real: entrega o estado atual e cada mudança; devolve o cancelamento. */
  subscribe(
    onData: (customers: Customer[]) => void,
    onError?: (error: Error) => void
  ): () => void;
  update(customer: Customer): Promise<void>;
  delete(id: string): Promise<void>;
}
