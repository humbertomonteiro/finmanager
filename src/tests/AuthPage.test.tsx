import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => ({
  signIn: vi.fn(async () => {}),
  signUp: vi.fn(async () => {}),
  resetPassword: vi.fn(async () => {}),
}));

vi.mock("../presenters/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    signIn: authMock.signIn,
    signUp: authMock.signUp,
    resetPassword: authMock.resetPassword,
    reauthenticate: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
  }),
}));

import AuthPage from "../presenters/pages/Auth";

describe("AuthPage", () => {
  it("faz login com e-mail e senha", async () => {
    render(<AuthPage />);
    fireEvent.change(screen.getByLabelText("E-mail"), {
      target: { value: "loja@exemplo.com" },
    });
    fireEvent.change(screen.getByLabelText("Senha"), {
      target: { value: "senha123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() =>
      expect(authMock.signIn).toHaveBeenCalledWith("loja@exemplo.com", "senha123")
    );
  });

  it("mostra erro amigável quando o login falha", async () => {
    authMock.signIn.mockRejectedValueOnce(
      new Error("E-mail ou senha incorretos. Tente novamente.")
    );
    render(<AuthPage />);
    fireEvent.change(screen.getByLabelText("E-mail"), {
      target: { value: "loja@exemplo.com" },
    });
    fireEvent.change(screen.getByLabelText("Senha"), {
      target: { value: "errada" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(
      await screen.findByText("E-mail ou senha incorretos. Tente novamente.")
    ).toBeInTheDocument();
  });

  it("recuperação de senha envia o link e avisa sem revelar a conta", async () => {
    render(<AuthPage />);
    fireEvent.click(screen.getByRole("button", { name: "Esqueci minha senha" }));
    fireEvent.change(screen.getByLabelText("E-mail"), {
      target: { value: "loja@exemplo.com" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Enviar link de recuperação" })
    );
    await waitFor(() =>
      expect(authMock.resetPassword).toHaveBeenCalledWith("loja@exemplo.com")
    );
    expect(await screen.findByText(/Se existir uma conta/)).toBeInTheDocument();
  });

  it("não oferece cadastro (cadastros desativados em produção)", () => {
    render(<AuthPage />);
    expect(screen.queryByRole("tab", { name: "Criar conta" })).not.toBeInTheDocument();
    expect(screen.queryByText("Criar conta")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeInTheDocument();
    expect(authMock.signUp).not.toHaveBeenCalled();
  });

  it("mostrar/ocultar senha alterna a visibilidade", () => {
    render(<AuthPage />);
    const password = screen.getByLabelText("Senha");
    expect(password).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(password).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Ocultar senha" }));
    expect(password).toHaveAttribute("type", "password");
  });
});
