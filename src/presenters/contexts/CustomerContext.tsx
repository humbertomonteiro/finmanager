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

  const customerService = useMemo(
    () => new CustomerService(new CustomerRepository(() => uid)),
    [uid]
  );

  const fetchCustomers = useCallback(async () => {
    if (!uid) {
      setCustomers([]);
      return;
    }
    const result = await customerService.getAll();
    setCustomers(result);
  }, [customerService, uid]);

  const createCustomer = useCallback(
    async (customer: Customer): Promise<string> => {
      const id = await customerService.save(customer);
      await fetchCustomers();
      return id;
    },
    [customerService, fetchCustomers]
  );

  const updateCustomer = useCallback(
    async (customer: Customer): Promise<void> => {
      await customerService.update(customer);
      await fetchCustomers();
    },
    [customerService, fetchCustomers]
  );

  const deleteCustomer = useCallback(
    async (id: string): Promise<void> => {
      await customerService.delete(id);
      await fetchCustomers();
    },
    [customerService, fetchCustomers]
  );

  useEffect(() => {
    fetchCustomers().catch((error) =>
      console.error("Erro ao carregar clientes:", error)
    );
  }, [fetchCustomers]);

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
