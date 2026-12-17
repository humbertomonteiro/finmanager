import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ProductService } from "../../domain/services/ProductService";
import { ProductRepository } from "../../infrastructure/repositories/FirebaseProductRepository";
import { TransactionRepository } from "../../infrastructure/repositories/FirebaseTransactionRepository";
import { CustomerRepository } from "../../infrastructure/repositories/FirebaseCustomerRepository";
import { CategoryRepository } from "../../infrastructure/repositories/FirebaseCategoryRepository";
import { CreditPaymentRepository } from "../../infrastructure/repositories/FirebaseCreditPaymentRepository";
import { FiadoChargeRepository } from "../../infrastructure/repositories/FirebaseFiadoChargeRepository";
import { SettingsRepository } from "../../infrastructure/repositories/FirebaseSettingsRepository";
import { OrderRepository } from "../../infrastructure/repositories/FirebaseOrderRepository";
import { CashClosingRepository } from "../../infrastructure/repositories/FirebaseCashClosingRepository";
import type { CorrectionInput } from "../../domain/services/cashClosing";
import { Product } from "../../domain/entities/Product";
import {
  AdjustStockUsecase,
  StockAdjustment,
} from "../../domain/usecases/AdjustStockUsecase";
import {
  ResetSystemUsecase,
  ResetType,
} from "../../domain/usecases/ResetSystemUsecase";
import { useAuth } from "./AuthContext";

type ProductContextType = {
  products: Product[];
  fetchProducts: () => Promise<void>;
  createProduct: (product: Product) => Promise<string>;
  updateProduct: (product: Product) => Promise<void>;
  updateProductPricesOnly: (
    id: string,
    costPriceCents: number,
    salePriceCents: number
  ) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  adjustStock: (
    adjustment: StockAdjustment,
    correction?: CorrectionInput
  ) => Promise<void>;
  adjustStockBatch: (
    adjustments: StockAdjustment[],
    correction?: CorrectionInput
  ) => Promise<void>;
  resetSystem: (resetType: ResetType) => Promise<void>;
};

export const ProductContext = createContext<ProductContextType | undefined>(
  undefined
);

export const ProductProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [products, setProducts] = useState<Product[]>([]);

  const deps = useMemo(() => {
    const getUid = () => uid;
    const productRepository = new ProductRepository(getUid);
    const transactionRepository = new TransactionRepository(getUid);
    const customerRepository = new CustomerRepository(getUid);
    const categoryRepository = new CategoryRepository(getUid);
    return {
      productRepository,
      productService: new ProductService(productRepository),
      adjustStockUsecase: new AdjustStockUsecase(
        productRepository,
        transactionRepository
      ),
      resetSystemUsecase: new ResetSystemUsecase(
        productRepository,
        transactionRepository,
        customerRepository,
        categoryRepository,
        new CreditPaymentRepository(getUid),
        new FiadoChargeRepository(getUid),
        new SettingsRepository(getUid),
        new OrderRepository(getUid),
        new CashClosingRepository(getUid)
      ),
    };
  }, [uid]);

  // Atualização manual rara: lê do cache local (0 leituras de servidor),
  // porque o listener abaixo mantém o estado sincronizado.
  const fetchProducts = useCallback(async () => {
    if (!uid) {
      setProducts([]);
      return;
    }
    const cached = await deps.productRepository.getAllFromCache();
    if (cached.length > 0) {
      setProducts(cached);
      return;
    }
    const result = await deps.productService.getAll();
    setProducts(result);
  }, [deps, uid]);

  const createProduct = useCallback(
    async (product: Product) => {
      const productId = await deps.productService.save(product);
      return productId;
    },
    [deps]
  );

  const updateProduct = useCallback(
    async (product: Product) => {
      await deps.productService.update(product);
    },
    [deps]
  );

  const updateProductPricesOnly = useCallback(
    async (id: string, costPriceCents: number, salePriceCents: number) => {
      await deps.productService.updatePricesOnly(id, costPriceCents, salePriceCents);
    },
    [deps]
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      await deps.productService.delete(id);
    },
    [deps]
  );

  const adjustStock = useCallback(
    async (adjustment: StockAdjustment, correction?: CorrectionInput) => {
      await deps.adjustStockUsecase.execute(adjustment, correction);
    },
    [deps]
  );

  const adjustStockBatch = useCallback(
    async (adjustments: StockAdjustment[], correction?: CorrectionInput) => {
      await deps.adjustStockUsecase.executeBatch(adjustments, correction);
    },
    [deps]
  );

  const resetSystem = useCallback(
    async (resetType: ResetType) => {
      await deps.resetSystemUsecase.execute(resetType);
    },
    [deps]
  );

  useEffect(() => {
    if (!uid) {
      setProducts([]);
      return;
    }
    return deps.productRepository.subscribe(setProducts, (error) =>
      console.error("Erro ao carregar produtos:", error)
    );
  }, [deps, uid]);

  return (
    <ProductContext.Provider
      value={{
        products,
        fetchProducts,
        createProduct,
        updateProduct,
        updateProductPricesOnly,
        deleteProduct,
        adjustStock,
        adjustStockBatch,
        resetSystem,
      }}
    >
      {children}
    </ProductContext.Provider>
  );
};

export const useProduct = () => {
  const context = useContext(ProductContext);
  if (!context)
    throw new Error("useProduct must be used within a ProductProvider");
  return context;
};
