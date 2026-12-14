/** Extrai uma mensagem legível de um erro desconhecido. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "Algo deu errado. Tente novamente.";
}
