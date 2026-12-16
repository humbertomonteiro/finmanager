import React, { useState, useMemo, useRef, useEffect } from "react";
import { Customer } from "../../../../../domain/entities/Customer";
import {
  findCustomerByName,
  searchCustomers,
} from "../../../../../domain/services/customerSearch";
import { errorMessage } from "../../../../../utils/errorMessage";
import styles from "./customerSearchInput.module.css";

interface CustomerSearchInputProps {
  customers: Customer[];
  selectedCustomer: Customer | null;
  onCustomerSelect: (customer: Customer | null) => void;
  /**
   * Cadastra um cliente novo e devolve o cliente criado (com id).
   * Quando presente, o seletor mostra a ação "Novo cliente" com cadastro
   * rápido inline (nome + telefone opcional) e já deixa o cliente
   * selecionado, sem sair do formulário.
   */
  onCreateCustomer?: (name: string, phone?: string) => Promise<Customer>;
  /** IDs de clientes recentes (mais recente primeiro) para o campo vazio. */
  recentIds?: string[];
  placeholder?: string;
  disabled?: boolean;
}

export const CustomerSearchInput: React.FC<CustomerSearchInputProps> = ({
  customers,
  selectedCustomer,
  onCustomerSelect,
  onCreateCustomer,
  recentIds,
  placeholder = "Buscar por nome ou telefone...",
  disabled = false,
}) => {
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(-1);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const ignoreBlur = useRef(false);

  // When a customer is already selected, show their name in the input
  useEffect(() => {
    if (selectedCustomer && !open && !creating) {
      setTerm(selectedCustomer.name);
    }
  }, [selectedCustomer, open, creating]);

  useEffect(() => {
    if (creating) nameRef.current?.focus();
  }, [creating]);

  const filtered = useMemo(
    () => searchCustomers(customers, term, { recentIds }),
    [customers, term, recentIds]
  );

  const duplicate = useMemo(
    () => (creating ? findCustomerByName(customers, newName) : undefined),
    [creating, customers, newName]
  );

  const showCreateRow = !!onCreateCustomer && !creating;
  const totalItems = filtered.length + (showCreateRow ? 1 : 0);
  const showRecentsHeader =
    !term.trim() && (recentIds?.length ?? 0) > 0 && filtered.length > 0;

  useEffect(() => {
    if (idx >= 0 && listRef.current) {
      const items = listRef.current.querySelectorAll("[data-item]");
      items[idx]?.scrollIntoView({ block: "nearest" });
    }
  }, [idx]);

  const select = (c: Customer) => {
    onCustomerSelect(c);
    setTerm(c.name);
    setOpen(false);
    setIdx(-1);
    setCreating(false);
  };

  const startCreate = () => {
    setNewName(term.trim());
    setNewPhone("");
    setCreateError("");
    setCreating(true);
    setOpen(false);
    setIdx(-1);
  };

  const cancelCreate = () => {
    setCreating(false);
    setCreateError("");
    setOpen(true);
    inputRef.current?.focus();
  };

  const saveNewCustomer = async () => {
    if (!onCreateCustomer || saving) return;
    const name = newName.trim();
    if (name.length < 2) {
      setCreateError("Nome deve ter ao menos 2 caracteres.");
      return;
    }
    if (duplicate) {
      setCreateError(
        `Já existe um cliente chamado "${duplicate.name}". Use o cadastrado.`
      );
      return;
    }
    setSaving(true);
    setCreateError("");
    try {
      const created = await onCreateCustomer(
        name,
        newPhone.trim() || undefined
      );
      select(created);
    } catch (err) {
      setCreateError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key !== "Escape") setOpen(true);
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setIdx((i) => (i < totalItems - 1 ? i + 1 : 0));
        break;
      case "ArrowUp":
        e.preventDefault();
        setIdx((i) => (i > 0 ? i - 1 : totalItems - 1));
        break;
      case "Enter":
        e.preventDefault();
        if (idx >= 0 && idx < filtered.length) {
          select(filtered[idx]);
        } else if (idx === filtered.length && showCreateRow) {
          startCreate();
        }
        break;
      case "Escape":
        setOpen(false);
        setIdx(-1);
        if (selectedCustomer) setTerm(selectedCustomer.name);
        break;
    }
  };

  const handleFocus = () => {
    if (disabled) return;
    setOpen(true);
    if (selectedCustomer) setTerm("");
  };

  const handleBlur = () => {
    if (!ignoreBlur.current) {
      setOpen(false);
      if (selectedCustomer) setTerm(selectedCustomer.name);
      else setTerm("");
    }
    ignoreBlur.current = false;
  };

  const isSelected = !!selectedCustomer;

  return (
    <div className={styles.wrapper}>
      <div
        className={`${styles.inputBox} ${open ? styles.inputBoxOpen : ""} ${isSelected ? styles.inputBoxSelected : ""}`}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          style={{ color: "var(--text-3)", flexShrink: 0 }}
        >
          <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          value={term}
          placeholder={isSelected ? selectedCustomer!.name : placeholder}
          onChange={(e) => {
            setTerm(e.target.value);
            setOpen(true);
            setIdx(-1);
          }}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKey}
          autoComplete="off"
          disabled={disabled}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label="Buscar cliente"
        />
        {isSelected && !disabled && (
          <button
            type="button"
            className={styles.clearBtn}
            title="Remover cliente selecionado"
            aria-label="Remover cliente selecionado"
            onMouseDown={(e) => {
              e.preventDefault();
              onCustomerSelect(null);
              setTerm("");
              setOpen(true);
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        )}
      </div>

      {isSelected && (
        <div className={styles.selectedBadge}>
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
          {selectedCustomer!.name}
          {selectedCustomer!.phone && (
            <span className={styles.selectedPhone}>
              {" "}
              · {selectedCustomer!.phone}
            </span>
          )}
        </div>
      )}

      {creating && (
        <div
          className={styles.createPanel}
          onMouseDown={() => {
            ignoreBlur.current = true;
          }}
        >
          <div className={styles.createTitle}>Novo cliente</div>
          <input
            ref={nameRef}
            className={styles.createInput}
            type="text"
            placeholder="Nome do cliente"
            aria-label="Nome do novo cliente"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void saveNewCustomer();
              }
              if (e.key === "Escape") cancelCreate();
            }}
          />
          <input
            className={styles.createInput}
            type="tel"
            inputMode="tel"
            placeholder="WhatsApp (opcional)"
            aria-label="Telefone do novo cliente"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void saveNewCustomer();
              }
              if (e.key === "Escape") cancelCreate();
            }}
          />
          {duplicate && (
            <button
              type="button"
              className={styles.duplicateHint}
              onClick={() => select(duplicate)}
            >
              Já existe "{duplicate.name}" — tocar para usar esse cliente
            </button>
          )}
          {createError && <div className={styles.createError}>{createError}</div>}
          <div className={styles.createActions}>
            <button
              type="button"
              className={styles.btnCancel}
              onClick={cancelCreate}
              disabled={saving}
            >
              Cancelar
            </button>
            <button
              type="button"
              className={styles.btnSave}
              onClick={() => void saveNewCustomer()}
              disabled={saving || newName.trim().length < 2}
            >
              {saving ? "Salvando…" : "Salvar e usar"}
            </button>
          </div>
        </div>
      )}

      {open && !creating && !disabled && (
        <div
          ref={listRef}
          className={styles.dropdown}
          onMouseDown={() => {
            ignoreBlur.current = true;
          }}
        >
          {showRecentsHeader && (
            <div className={styles.listHeader}>Clientes recentes</div>
          )}
          {filtered.map((c, i) => (
            <div
              key={c.id}
              data-item
              className={`${styles.item} ${i === idx ? styles.itemActive : ""}`}
              onClick={() => select(c)}
              onMouseEnter={() => setIdx(i)}
              role="option"
              aria-selected={i === idx}
            >
              <div className={styles.avatar}>
                {c.name.slice(0, 2).toUpperCase()}
              </div>
              <div className={styles.itemInfo}>
                <div className={styles.itemName}>{c.name}</div>
                {c.phone && <div className={styles.itemPhone}>{c.phone}</div>}
              </div>
            </div>
          ))}

          {filtered.length === 0 && (
            <div className={styles.noResults}>
              {term.trim()
                ? `Nenhum cliente encontrado para "${term.trim()}"`
                : "Nenhum cliente cadastrado ainda"}
            </div>
          )}

          {showCreateRow && (
            <div
              data-item
              className={`${styles.createOption} ${idx === filtered.length ? styles.itemActive : ""}`}
              onClick={startCreate}
              onMouseEnter={() => setIdx(filtered.length)}
              role="option"
              aria-selected={idx === filtered.length}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              {term.trim().length >= 2
                ? `Novo cliente "${term.trim()}"`
                : "Novo cliente"}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
