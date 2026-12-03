/*
 * Fotos das inspeções guardadas no aparelho, para abrir sem internet.
 *
 * As fotos ficam numa pasta privada do servidor e só abrem com um endereço
 * assinado — que precisa de internet para ser gerado. Sem sinal, a lista
 * aparecia com todos os quadros de foto vazios. Agora cada foto vista com
 * internet fica guardada no aparelho (Cache Storage, chaveada pelo caminho da
 * foto, não pelo endereço que muda), e a cópia automática baixa em segundo
 * plano as fotos das inspeções mais recentes da empresa.
 *
 * Nome do cache fora do prefixo "episafety-app-": a troca de versão do
 * aplicativo não apaga as fotos.
 */
import { enderecoDaFoto } from "@/lib/inspecoesStorage";

const NOME_CACHE = "episafety-fotos-inspecao";
const chave = (path: string) => `/__foto-inspecao/${encodeURIComponent(path)}`;
const urlsLocais = new Map<string, string>();

const temCache = () => typeof caches !== "undefined";

/** Endereço local (blob:) da foto guardada no aparelho, ou null. */
export async function fotoGuardada(path: string): Promise<string | null> {
  const pronto = urlsLocais.get(path);
  if (pronto) return pronto;
  if (!temCache()) return null;
  try {
    const resp = await (await caches.open(NOME_CACHE)).match(chave(path));
    if (!resp) return null;
    const url = URL.createObjectURL(await resp.blob());
    urlsLocais.set(path, url);
    return url;
  } catch { return null; }
}

async function jaGuardada(path: string): Promise<boolean> {
  if (!temCache()) return true;
  try { return !!(await (await caches.open(NOME_CACHE)).match(chave(path))); } catch { return true; }
}

/** Baixa a foto (endereço assinado) e guarda no aparelho. */
export async function guardarFoto(path: string, endereco?: string | null): Promise<boolean> {
  if (!temCache() || !navigator.onLine) return false;
  try {
    const url = endereco || (await enderecoDaFoto(path));
    if (!url) return false;
    const resp = await fetch(url);
    if (!resp.ok) return false;
    const blob = await resp.blob();
    await (await caches.open(NOME_CACHE)).put(chave(path), new Response(blob, { headers: { "Content-Type": blob.type || "image/jpeg" } }));
    return true;
  } catch { return false; }
}

/**
 * Baixa em segundo plano as fotos que ainda não estão no aparelho, uma de
 * cada vez (não disputa a internet com a tela aberta).
 */
export async function guardarFotosQueFaltam(paths: string[], limite = 300): Promise<number> {
  let baixadas = 0;
  for (const path of [...new Set(paths.filter(Boolean))].slice(0, limite)) {
    if (!navigator.onLine) break;
    if (await jaGuardada(path)) continue;
    if (await guardarFoto(path)) baixadas++;
  }
  return baixadas;
}
