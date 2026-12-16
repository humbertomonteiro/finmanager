import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  DEFAULT_SHOP_SETTINGS,
  normalizeShopSettings,
  type ShopSettings,
} from "../../domain/entities/ShopSettings";
import { SettingsRepository } from "../../infrastructure/repositories/FirebaseSettingsRepository";
import { useAuth } from "./AuthContext";

type SettingsContextType = {
  settings: ShopSettings;
  settingsLoaded: boolean;
  fetchSettings: () => Promise<void>;
  saveSettings: (settings: ShopSettings) => Promise<ShopSettings>;
};

export const SettingsContext = createContext<SettingsContextType | undefined>(
  undefined
);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [settings, setSettings] = useState<ShopSettings>(DEFAULT_SHOP_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const repository = useMemo(() => new SettingsRepository(() => uid), [uid]);

  const fetchSettings = useCallback(async () => {
    if (!uid) {
      setSettings(normalizeShopSettings(null));
      setSettingsLoaded(false);
      return;
    }
    const result = await repository.get();
    setSettings(result);
    setSettingsLoaded(true);
  }, [repository, uid]);

  const saveSettings = useCallback(
    async (next: ShopSettings) => {
      const saved = await repository.save(next);
      setSettings(saved);
      setSettingsLoaded(true);
      return saved;
    },
    [repository]
  );

  useEffect(() => {
    if (!uid) {
      setSettings(normalizeShopSettings(null));
      setSettingsLoaded(false);
      return;
    }
    return repository.subscribe(
      (result) => {
        setSettings(result);
        setSettingsLoaded(true);
      },
      (error) => console.error("Erro ao carregar configurações:", error)
    );
  }, [repository, uid]);

  return (
    <SettingsContext.Provider
      value={{ settings, settingsLoaded, fetchSettings, saveSettings }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const context = useContext(SettingsContext);
  if (!context)
    throw new Error("useSettings must be used within a SettingsProvider");
  return context;
};
