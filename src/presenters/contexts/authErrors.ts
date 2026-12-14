/** Traduz códigos de erro do Firebase Auth para mensagens amigáveis em pt-BR. */
export function friendlyAuthError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";

  switch (code) {
    case "auth/invalid-email":
      return "E-mail inválido. Confira o endereço digitado.";
    case "auth/user-disabled":
      return "Esta conta foi desativada. Fale com quem administra o sistema.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "E-mail ou senha incorretos. Tente novamente.";
    case "auth/email-already-in-use":
      return "Este e-mail já tem uma conta. Faça login ou recupere a senha.";
    case "auth/weak-password":
      return "Senha muito fraca. Use pelo menos 6 caracteres.";
    case "auth/too-many-requests":
      return "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
    case "auth/network-request-failed":
      return "Sem conexão com a internet. Verifique a rede e tente de novo.";
    case "auth/requires-recent-login":
      return "Por segurança, confirme sua senha para continuar.";
    case "auth/operation-not-allowed":
      return "Login por e-mail/senha não está ativado no Firebase. Ative em Authentication → Sign-in method.";
    default:
      return "Não foi possível concluir. Tente novamente em instantes.";
  }
}
