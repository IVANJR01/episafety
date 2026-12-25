import { isGDriveUrl, signGDriveProxyUrl } from "@/lib/googleDrive";

export interface FotoInspecaoItem {
  foto_antes?: string | null;
  foto_depois?: string | null;
  foto_antes_path?: string | null;
  foto_depois_path?: string | null;
}

/**
 * Pré-assina em lote e sem duplicidade todas as URLs legadas do Google Drive
 * usadas nos itens do relatório de inspeção. Falhas individuais não interrompem o lote.
 */
export async function preAssinarFotosDrive(
  itens: FotoInspecaoItem[],
  assinarFn: (url: string, raw?: boolean) => Promise<string | null> = signGDriveProxyUrl,
): Promise<Map<string, string>> {
  const urlsUnicas = new Set<string>();
  for (const item of itens) {
    if (!item.foto_antes_path && item.foto_antes && isGDriveUrl(item.foto_antes)) {
      urlsUnicas.add(item.foto_antes);
    }
    if (!item.foto_depois_path && item.foto_depois && isGDriveUrl(item.foto_depois)) {
      urlsUnicas.add(item.foto_depois);
    }
  }

  const resultado = new Map<string, string>();
  if (urlsUnicas.size === 0) return resultado;

  await Promise.all(
    Array.from(urlsUnicas).map(async (url) => {
      try {
        const signed = await assinarFn(url, true);
        if (signed) resultado.set(url, signed);
      } catch {
        // Falha isolada de assinatura não deve quebrar a geração do PDF
      }
    }),
  );

  return resultado;
}

export function resolverFotoInspecaoPdf(params: {
  path: string | null;
  legacy: string | null;
  locais: Map<string, string>;
  assinadas: Map<string, string>;
  pendentesLocais: Map<string, string>;
  driveAssinadas: Map<string, string>;
  isOfflineMarker: (v?: string | null) => boolean;
  isValidUrl: (v?: string | null) => boolean;
}): { src: string | null; driveFalhou: boolean } {
  const {
    path,
    legacy,
    locais,
    assinadas,
    pendentesLocais,
    driveAssinadas,
    isOfflineMarker,
    isValidUrl,
  } = params;

  if (path) {
    return { src: locais.get(path) || assinadas.get(path) || null, driveFalhou: false };
  }
  if (isOfflineMarker(legacy)) {
    return { src: pendentesLocais.get(legacy!) || null, driveFalhou: false };
  }
  if (!isValidUrl(legacy)) {
    return { src: null, driveFalhou: false };
  }
  if (isGDriveUrl(legacy!)) {
    const signed = driveAssinadas.get(legacy!) || null;
    return { src: signed, driveFalhou: !signed };
  }
  return { src: legacy, driveFalhou: false };
}
