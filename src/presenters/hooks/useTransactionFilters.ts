// src/hooks/useTransactionFilters.ts
import { useState, useMemo, useEffect } from "react";
import { Transaction } from "../../domain/entities/Transaction";
import { startOfMonthCivil, todayCivilDate } from "../../domain/civilDate";
import { FilterState, SortField, SortOrder } from "../../types/filters";

interface UseTransactionFiltersReturn {
  filters: FilterState;
  filteredTransactions: Transaction[];
  paginatedTransactions: Transaction[];
  currentPage: number;
  totalPages: number;
  updateFilters: (newFilters: FilterState) => void;
  updateSort: (sortBy: SortField, sortOrder: SortOrder) => void;
  setCurrentPage: (page: number) => void;
  goToNextPage: () => void;
  goToPrevPage: () => void;
}

export const useTransactionFilters = (
  transactions: Transaction[],
  itemsPerPage: number = 6
): UseTransactionFiltersReturn => {
  const [filters, setFilters] = useState<FilterState>({
    type: "all",
    searchTerm: "",
    sortBy: "date",
    sortOrder: "desc",
    startDate: "",
    endDate: "",
    paymentStatus: "all",
  });

  const [currentPage, setCurrentPage] = useState(1);

  // Configurar datas padrão para o mês atual (datas civis)
  useEffect(() => {
    const today = todayCivilDate();
    setFilters((prev) => ({
      ...prev,
      startDate: prev.startDate || startOfMonthCivil(today),
      endDate: prev.endDate || today,
    }));
  }, []);

  const filteredTransactions = useMemo(() => {
    const filtered = transactions.filter((transaction) => {
      // Filtro por tipo
      const matchesType =
        filters.type === "all" || transaction.type === filters.type;

      // Filtro por status de pagamento (para fiados)
      let matchesPaymentStatus = true;
      if (filters.paymentStatus === "pending") {
        matchesPaymentStatus =
          transaction.type === "credit_sale" && !transaction.isPaid;
      } else if (filters.paymentStatus === "paid") {
        matchesPaymentStatus =
          transaction.type !== "credit_sale" ||
          (transaction.type === "credit_sale" && !!transaction.isPaid);
      }

      // Filtro por termo de busca
      const matchesSearch =
        filters.searchTerm === "" ||
        transaction.description
          ?.toLowerCase()
          .includes(filters.searchTerm.toLowerCase()) ||
        transaction.id
          ?.toLowerCase()
          .includes(filters.searchTerm.toLowerCase()) ||
        transaction.customerName
          ?.toLowerCase()
          .includes(filters.searchTerm.toLowerCase()) ||
        transaction.items?.some((item) =>
          item.name.toLowerCase().includes(filters.searchTerm.toLowerCase())
        );

      // Filtro por data civil (AAAA-MM-DD)
      let matchesDate = true;
      if (filters.startDate) {
        matchesDate = matchesDate && transaction.dateCivil >= filters.startDate;
      }
      if (filters.endDate) {
        matchesDate = matchesDate && transaction.dateCivil <= filters.endDate;
      }

      return (
        matchesType && matchesSearch && matchesDate && matchesPaymentStatus
      );
    });

    // Ordenação
    filtered.sort((a, b) => {
      let aValue: string | number, bValue: string | number;

      switch (filters.sortBy) {
        case "date":
          aValue = a.dateCivil;
          bValue = b.dateCivil;
          break;
        case "value":
          aValue = a.valueCents;
          bValue = b.valueCents;
          break;
        case "type":
          aValue = a.type;
          bValue = b.type;
          break;
        default:
          aValue = a.dateCivil;
          bValue = b.dateCivil;
      }

      const cmp =
        typeof aValue === "string" && typeof bValue === "string"
          ? aValue.localeCompare(bValue)
          : Number(aValue) - Number(bValue);
      return filters.sortOrder === "asc" ? cmp : -cmp;
    });

    return filtered;
  }, [transactions, filters]);

  const totalPages = Math.ceil(filteredTransactions.length / itemsPerPage);

  const paginatedTransactions = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredTransactions.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredTransactions, currentPage, itemsPerPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    filters.type,
    filters.searchTerm,
    filters.sortBy,
    filters.sortOrder,
    filters.startDate,
    filters.endDate,
    filters.paymentStatus,
  ]);

  const updateFilters = (newFilters: FilterState) => {
    setFilters(newFilters);
  };

  const updateSort = (sortBy: SortField, sortOrder: SortOrder) => {
    setFilters((prev) => ({ ...prev, sortBy, sortOrder }));
  };

  const goToNextPage = () => {
    setCurrentPage((prev) => Math.min(prev + 1, totalPages));
  };

  const goToPrevPage = () => {
    setCurrentPage((prev) => Math.max(prev - 1, 1));
  };

  return {
    filters,
    filteredTransactions,
    paginatedTransactions,
    currentPage,
    totalPages,
    updateFilters,
    updateSort,
    setCurrentPage,
    goToNextPage,
    goToPrevPage,
  };
};
