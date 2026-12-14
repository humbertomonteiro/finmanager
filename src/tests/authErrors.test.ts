import { describe, expect, it } from "vitest";
import { friendlyAuthError } from "../presenters/contexts/authErrors";

describe("friendlyAuthError", () => {
  it("traduz credencial inválida sem revelar se o e-mail existe", () => {
    expect(friendlyAuthError({ code: "auth/invalid-credential" })).toBe(
      "E-mail ou senha incorretos. Tente novamente."
    );
    expect(friendlyAuthError({ code: "auth/user-not-found" })).toBe(
      friendlyAuthError({ code: "auth/wrong-password" })
    );
  });

  it("traduz e-mail já cadastrado e senha fraca", () => {
    expect(friendlyAuthError({ code: "auth/email-already-in-use" })).toMatch(
      /já tem uma conta/
    );
    expect(friendlyAuthError({ code: "auth/weak-password" })).toMatch(
      /pelo menos 6 caracteres/
    );
  });

  it("traduz rede e excesso de tentativas", () => {
    expect(friendlyAuthError({ code: "auth/network-request-failed" })).toMatch(
      /Sem conexão/
    );
    expect(friendlyAuthError({ code: "auth/too-many-requests" })).toMatch(
      /Muitas tentativas/
    );
  });

  it("usa mensagem genérica para erros desconhecidos", () => {
    expect(friendlyAuthError(new Error("boom"))).toMatch(/Não foi possível/);
    expect(friendlyAuthError(null)).toMatch(/Não foi possível/);
    expect(friendlyAuthError(undefined)).toMatch(/Não foi possível/);
  });
});
