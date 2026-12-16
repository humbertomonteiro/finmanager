import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { CustomerService } from "../../domain/services/CustomerService";
import { CustomerRepository } from "../../infrastructure/repositories/FirebaseCustomerRepository";
import { Customer } from "../../domain/entities/Customer";
import { useAuth } from "./AuthContext";

type CustomerContextType = {
  customers: Customer[];
  fetchCustomers: () => Promise<void>;
  createCustomer: (customer: Customer) => Promise<string>;
  updateCustomer: (customer: Customer) => Promise<void>;
  deleteCustomer: (id: string) => Promise<void>;
};

export const CustomerContext = createContext<CustomerContextType | undefined>(
  undefined
);

export const CustomerProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [customers, setCustomers] = useState<Customer[]>([]);

  const customerRepository = useMemo(
    () => new CustomerRepository(() => uid),
    [uid]
  );
  const customerService = useMemo(
    () => new CustomerService(customerRepository),
    [customerRepository]
  );

  // Atualização manual rara: lê do cache local (0 leituras de servidor),
  // porque o listener abaixo mantém o estado sincronizado.
  const fetchCustomers = useCallback(async () => {
    if (!uid) {
      setCustomers([]);
      return;
    }
    const cached = await customerRepository.getAllFromCache();
    if (cached.length > 0) {
      setCustomers(cached);
      return;
    }
    const result = await customerService.getAll();
    setCustomers(result);
  }, [customerRepository, customerService, uid]);

  const createCustomer = useCallback(
    async (customer: Customer): Promise<string> => {
      const id = await customerService.save(customer);
      return id;
    },
    [customerService]
  );

  const updateCustomer = useCallback(
    async (customer: Customer): Promise<void> => {
      await customerService.update(customer);
    },
    [customerService]
  );

  const deleteCustomer = useCallback(
    async (id: string): Promise<void> => {
      await customerService.delete(id);
    },
    [customerService]
  );

  useEffect(() => {
    if (!uid) {
      setCustomers([]);
      return;
    }
    return customerRepository.subscribe(setCustomers, (error) =>
      console.error("Erro ao carregar clientes:", error)
    );
  }, [customerRepository, uid]);

  return (
    <CustomerContext.Provider
      value={{
        customers,
        fetchCustomers,
        createCustomer,
        updateCustomer,
        deleteCustomer,
      }}
    >
      {children}
    </CustomerContext.Provider>
  );
};

export const useCustomer = () => {
  const context = useContext(CustomerContext);
  if (!context)
    throw new Error("useCustomer must be used within a CustomerProvider");
  return context;
};
