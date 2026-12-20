const CHAVE = "sst-densidade-interface";

export type DensidadeInterface = "comfortable" | "compact";

export function lerDensidade(): DensidadeInterface {
  try {
    return localStorage.getItem(CHAVE) === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

export function aplicarDensidade(valor: DensidadeInterface) {
  document.documentElement.dataset.density = valor;
  try {
    localStorage.setItem(CHAVE, valor);
  } catch {
    /* sem armazenamento: a sessão atual ainda respeita a escolha */
  }
}
