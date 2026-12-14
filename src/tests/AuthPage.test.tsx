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

  it("cadastro exige senhas iguais", async () => {
    render(<AuthPage />);
    fireEvent.click(screen.getByRole("tab", { name: "Criar conta" }));
    fireEvent.change(screen.getByLabelText("E-mail"), {
      target: { value: "loja@exemplo.com" },
    });
    fireEvent.change(screen.getByLabelText("Senha"), {
      target: { value: "senha123" },
    });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), {
      target: { value: "outra123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar conta e entrar" }));
    expect(await screen.findByText(/senhas não conferem/)).toBeInTheDocument();
    expect(authMock.signUp).not.toHaveBeenCalled();
  });
});
