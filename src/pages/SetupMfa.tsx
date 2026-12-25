import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useMfaStatus } from "@/hooks/useMfaStatus";
import { ShieldCheck } from "lucide-react";

interface MfaFactorRow {
  id: string;
  status?: string | null;
}

function getMfaErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err !== null && "message" in err && typeof (err as { message?: unknown }).message === "string") {
    return (err as { message: string }).message;
  }
  return fallback;
}

export default function SetupMfa() {
  const navigate = useNavigate();
  const location = useLocation();
  const destinoPosMfa = (location.state as { from?: string } | null)?.from || "/";
  const { toast } = useToast();
  const status = useMfaStatus();
  const [enrolling, setEnrolling] = useState(false);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [activeFactorId, setActiveFactorId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.mfa.listFactors().then(({ data }) => {
      if (cancelled) return;
      const verified = ((data?.totp ?? []) as MfaFactorRow[]).find((f) => f.status === "verified");
      setActiveFactorId(verified?.id ?? null);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [status.hasMfa, status.isAal2]);

  const verifyExistingFactor = async () => {
    if (!activeFactorId || code.length !== 6) return;
    setVerifying(true);
    try {
      const { data: challenge, error: cErr } = await supabase.auth.mfa.challenge({ factorId: activeFactorId });
      if (cErr) throw cErr;
      const { error: vErr } = await supabase.auth.mfa.verify({
        factorId: activeFactorId,
        challengeId: challenge.id,
        code,
      });
      if (vErr) throw vErr;
      await supabase.auth.refreshSession?.().catch(() => {});
      setCode("");
      toast({ title: "Sessão elevada para 2FA (AAL2)!" });
      setTimeout(() => navigate(destinoPosMfa, { replace: true }), 600);
    } catch (e: unknown) {
      toast({ title: "Código inválido", description: getMfaErrorMessage(e, "Verifique o código TOTP."), variant: "destructive" });
    } finally {
      setVerifying(false);
    }
  };

  const removeActiveFactor = async () => {
    if (!activeFactorId) return;
    setRemoving(true);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: activeFactorId });
      if (error) throw error;
      setActiveFactorId(null);
      toast({ title: "Autenticador removido", description: "Você já pode cadastrar um novo dispositivo TOTP." });
    } catch (e: unknown) {
      toast({ title: "Não foi possível remover", description: getMfaErrorMessage(e, "Faça login com 2FA antes de remover."), variant: "destructive" });
    } finally {
      setRemoving(false);
    }
  };

  const startEnroll = async () => {
    setEnrolling(true);
    try {
      // Remove any unverified factor first
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const f of [...(existing?.totp ?? []), ...(existing?.all ?? [])]) {
        if (f.status !== "verified") {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `SafetySolucoes-${Date.now()}`,
      });
      if (error) throw error;
      setFactorId(data.id);
      setQrSvg(data.totp.qr_code);
      setSecret(data.totp.secret);
    } catch (e: unknown) {
      toast({ title: "Erro ao iniciar 2FA", description: getMfaErrorMessage(e, "Falha ao gerar QR Code."), variant: "destructive" });
    } finally {
      setEnrolling(false);
    }
  };

  const verifyCode = async () => {
    if (!factorId || code.length !== 6) return;
    setVerifying(true);
    try {
      const { data: challenge, error: cErr } = await supabase.auth.mfa.challenge({ factorId });
      if (cErr) throw cErr;
      const { error: vErr } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code,
      });
      if (vErr) throw vErr;
      await supabase.auth.refreshSession?.().catch(() => {});
      toast({ title: "2FA ativado com sucesso!" });
      setTimeout(() => navigate(destinoPosMfa, { replace: true }), 800);
    } catch (e: unknown) {
      toast({ title: "Código inválido", description: getMfaErrorMessage(e, "Verifique o código TOTP."), variant: "destructive" });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-3">
          <div className="mx-auto w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
            <ShieldCheck className="w-7 h-7 text-primary" />
          </div>
          <CardTitle>Autenticação em duas etapas (2FA)</CardTitle>
          <p className="text-sm text-muted-foreground">
            Como administrador, você precisa configurar o 2FA para proteger o acesso da empresa.
            {status.required && !status.enforced && (
              <span className="block mt-2 text-amber-600 font-medium">
                Prazo restante: {status.graceDaysRemaining} dia(s)
              </span>
            )}
            {status.enforced && (
              <span className="block mt-2 text-destructive font-medium">
                Prazo expirado — configure agora para continuar usando rotas sensíveis.
              </span>
            )}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {!qrSvg ? (
            <>
              {status.hasMfa && !status.isAal2 && activeFactorId ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Seu 2FA já está cadastrado. Confirme o código atual para elevar esta sessão para AAL2:
                  </p>
                  <Input
                    inputMode="numeric"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                  />
                  <Button className="w-full" onClick={verifyExistingFactor} disabled={verifying || code.length !== 6}>
                    {verifying ? "Validando..." : "Confirmar código 2FA"}
                  </Button>
                </div>
              ) : status.hasMfa && status.isAal2 ? (
                <div className="space-y-3 text-center">
                  <p className="text-sm font-medium text-emerald-600">
                    Autenticação em duas etapas ativa e verificada (AAL2).
                  </p>
                  {activeFactorId && (
                    <Button variant="outline" className="w-full" onClick={removeActiveFactor} disabled={removing}>
                      {removing ? "Removendo..." : "Remover e reconfigurar autenticador"}
                    </Button>
                  )}
                  <Button variant="ghost" className="w-full" onClick={() => navigate("/")}>
                    Voltar ao painel
                  </Button>
                </div>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Use um app autenticador (Google Authenticator, Authy, 1Password, Microsoft Authenticator).
                  </p>
                  <Button className="w-full" onClick={startEnroll} disabled={enrolling}>
                    {enrolling ? "Gerando QR Code..." : "Configurar 2FA agora"}
                  </Button>
                </>
              )}
              <div className="pt-2 border-t text-xs text-muted-foreground space-y-1">
                <p className="font-medium text-foreground">Recuperação de acesso:</p>
                <p>
                  Caso perca o dispositivo autenticador, outro Super Administrador deve remover o fator no painel de Autenticação do Supabase para permitir novo pareamento.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-center">
                {qrSvg.startsWith("data:image/") ? (
                  <img src={qrSvg} alt="QR Code MFA TOTP" className="bg-white p-3 rounded w-48 h-48 object-contain" />
                ) : (
                  <div className="bg-white p-3 rounded" dangerouslySetInnerHTML={{ __html: qrSvg }} />
                )}
              </div>
              {secret && (
                <div className="text-xs text-center text-muted-foreground break-all">
                  Ou digite a chave manualmente: <code className="bg-muted px-2 py-1 rounded">{secret}</code>
                </div>
              )}
              <div>
                <Label>Código de 6 dígitos</Label>
                <Input
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                />
              </div>
              <Button className="w-full" onClick={verifyCode} disabled={verifying || code.length !== 6}>
                {verifying ? "Verificando..." : "Confirmar e ativar"}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
