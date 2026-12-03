import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { enderecoDaFoto, enderecoGuardado } from "@/lib/inspecoesStorage";
import DriveImage from "@/components/DriveImage";

interface InspecaoImageProps {
  /** Path canônico no bucket inspecoes-fotos (novos registros). */
  path?: string | null;
  /** URL/base64 legado ou preview offline. */
  legacyUrl?: string | null;
  alt: string;
  className?: string;
  thumbnail?: boolean;
}

/**
 * Foto de inspeção, priorizando o path do Storage privado ou URLs do Google Drive.
 *
 * Só pede o endereço quando a foto está para aparecer na tela (perto da área
 * visível). A lista é desenhada duas vezes — computador e celular, uma delas
 * escondida — e com 120 apontamentos isso disparava centenas de pedidos ao
 * abrir. Escondida ou lá embaixo da lista, a foto não pede nada até chegar a
 * vez dela. O endereço vem em lote e é reaproveitado (src/lib/inspecoesStorage.ts).
 */
export default function InspecaoImage({ path, legacyUrl, alt, className, thumbnail }: InspecaoImageProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(() => (path ? enderecoGuardado(path) : null));
  const [visivel, setVisivel] = useState(false);
  const [error, setError] = useState(false);
  const caixa = useRef<HTMLDivElement | null>(null);

  // Perto da tela? (sem IntersectionObserver, carrega direto)
  useEffect(() => {
    if (!path || signedUrl) return;
    const el = caixa.current;
    if (!el || typeof IntersectionObserver === "undefined") { setVisivel(true); return; }
    const obs = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) { setVisivel(true); obs.disconnect(); }
    }, { rootMargin: "400px 0px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [path, signedUrl]);

  useEffect(() => {
    let alive = true;
    setError(false);
    if (!path) { setSignedUrl(null); return; }
    const pronto = enderecoGuardado(path);
    if (pronto) { setSignedUrl(pronto); return; }
    setSignedUrl(null);
    if (!visivel) return;
    enderecoDaFoto(path).then((url) => {
      if (!alive) return;
      setSignedUrl(url);
      if (!url) setError(true);
    });
    return () => { alive = false; };
  }, [path, visivel]);

  if (path) {
    if (error) {
      return (
        <div className={cn("flex items-center justify-center bg-muted rounded border", className)}>
          <ImageOff className="w-4 h-4 text-muted-foreground" />
        </div>
      );
    }
    if (!signedUrl) {
      return (
        <div ref={caixa} className={cn("rounded border overflow-hidden", className)}>
          <Skeleton className="w-full h-full min-h-[3rem]" />
        </div>
      );
    }
    return (
      <img
        src={signedUrl}
        alt={alt}
        className={cn("object-cover rounded border", className)}
        style={{ imageOrientation: "from-image" }}
        loading="lazy"
        decoding="async"
        onError={() => setError(true)}
      />
    );
  }

  if (!legacyUrl) return null;

  if (legacyUrl.includes("drive.google.com")) {
    return <DriveImage src={legacyUrl} alt={alt} className={className} thumbnail={thumbnail} />;
  }

  return (
    <img
      src={legacyUrl}
      alt={alt}
      className={cn("object-cover rounded border", className)}
      style={{ imageOrientation: "from-image" }}
      loading="lazy"
      decoding="async"
      onError={() => setError(true)}
    />
  );
}
