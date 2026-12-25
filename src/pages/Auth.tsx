import { useState, useEffect } from "react";
import { Download } from "lucide-react";
import { Link } from "react-router-dom";
import logoEpiSafety from "@/assets/logo-episafety.png";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { getPasswordResetRedirectUrl } from "@/lib/authState";
import InstallBanner from "@/components/InstallBanner";
import { pedirInstalacao } from "@/lib/instalarPwa";

/*
 * Não existe autocadastro.
 *
 * Quem libera acesso é o administrador da empresa, ou alguém autorizado
 * por ele, pela tela de Usuários Liberados. Por isso o modo "signup" saiu
 * inteiro — e não só o link: deixar `supabase.auth.signUp` no código, sem
 * botão que chegue nele, seria uma porta fechada só por fora.
 *
 * Sobraram entrar e recuperar senha.
 */
type AuthMode = "login" | "forgot" | "mfa";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface NavigatorStandalone extends Navigator {
  standalone?: boolean;
}

interface TotpFactorItem {
  id: string;
  status?: string | null;
}

interface MfaAssuranceInfo {
  currentLevel?: string | null;
  nextLevel?: string | null;
}

export default function Auth() {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [forgotCooldownUntil, setForgotCooldownUntil] = useState(0);
  const [loading, setLoading] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallButton, setShowInstallButton] = useState(false);
  const { toast } = useToast();


  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
      setShowInstallButton(true);
    };
    window.addEventListener("beforeinstallprompt", handler);

    const isStandalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as NavigatorStandalone).standalone === true;
    if (isStandalone) {
      setShowInstallButton(false);
    }

    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const sessionRes = await supabase.auth.getSession?.();
        if (!alive || !sessionRes?.data?.session) return;
        const [{ data: aal }, { data: factors }] = await Promise.all([
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          supabase.auth.mfa.listFactors(),
        ]);
        if (!alive) return;
        const verifiedTotp = ((factors?.totp ?? []) as TotpFactorItem[]).find((f) => f.status === "verified");
        if (verifiedTotp && (aal as MfaAssuranceInfo | null)?.currentLevel !== "aal2") {
          setMfaFactorId(verifiedTotp.id);
          setMode("mfa");
        }
      } catch {
        /* mantém fluxo padrão de login */
      }
    })();
    return () => { alive = false; };
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    const resultado = await pedirInstalacao(installPrompt);
    setInstallPrompt(null);
    if (resultado === "aceito") setShowInstallButton(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (mode === "forgot") {
        const agora = Date.now();
        if (agora < forgotCooldownUntil) {
          const restam = Math.ceil((forgotCooldownUntil - agora) / 1000);
          toast({
            title: "Aguarde antes de tentar novamente",
            description: `Você poderá solicitar outro link em ${restam}s.`,
            variant: "destructive",
          });
          setLoading(false);
          return;
        }
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: getPasswordResetRedirectUrl(),
        });
        setForgotCooldownUntil(Date.now() + 60_000);
        if (error && /rate limit|too many/i.test(error.message)) {
          throw new Error("Muitas solicitações. Aguarde alguns minutos antes de tentar novamente.");
        }
        toast({
          title: "Solicitação recebida",
          description: "Se o e-mail estiver cadastrado, enviaremos as instruções para redefinir a senha.",
        });
        setMode("login");
      } else if (mode === "mfa") {
        if (!mfaFactorId || totpCode.length !== 6) {
          toast({ title: "Informe o código de 6 dígitos", variant: "destructive" });
          setLoading(false);
          return;
        }
        const { data: ch, error: cErr } = await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
        if (cErr) throw cErr;
        const { error: vErr } = await supabase.auth.mfa.verify({
          factorId: mfaFactorId,
          challengeId: ch.id,
          code: totpCode,
        });
        if (vErr) throw new Error("Código de verificação inválido ou expirado.");
        await supabase.auth.refreshSession?.().catch(() => {});
        setTotpCode("");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        const [{ data: aal }, { data: factors }] = await Promise.all([
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          supabase.auth.mfa.listFactors(),
        ]);
        const verifiedTotp = ((factors?.totp ?? []) as TotpFactorItem[]).find((f) => f.status === "verified");
        const aalInfo = aal as MfaAssuranceInfo | null;
        if (verifiedTotp && aalInfo?.nextLevel === "aal2" && aalInfo?.currentLevel !== "aal2") {
          setMfaFactorId(verifiedTotp.id);
          setTotpCode("");
          setMode("mfa");
          toast({
            title: "Verificação em duas etapas",
            description: "Digite o código de 6 dígitos do seu aplicativo autenticador.",
          });
          setLoading(false);
          return;
        }
      }

    } catch (error: unknown) {
      const errName = error instanceof Error ? error.name : undefined;
      const rawMessage = error instanceof Error ? error.message : String(error ?? "");
      const description = /failed to fetch|networkerror|load failed/i.test(rawMessage)
        ? "Não foi possível conectar ao Supabase. Verifique as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no ambiente Preview da Vercel."
        : /invalid login credentials/i.test(rawMessage)
        ? "E-mail ou senha inválidos."
        : rawMessage || "Não foi possível concluir a autenticação.";
      console.error("[AUTH_LOGIN_ERROR]", { name: errName });
      toast({ title: "Falha na autenticação", description, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4 pb-36">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-4">
          <img alt="SafetySoluções" className="mx-auto w-32 h-32 object-contain" src="/marca/logo-256.webp" />
          <div>
            <CardTitle className="text-2xl">SafetySoluções</CardTitle>
            <p className="text-sm text-muted-foreground mt-1">Segurança do Trabalho</p>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode !== "mfa" ? (
              <>
                <div>
                  <Label>Email</Label>
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="seu@email.com" required />
                </div>
                {mode === "login" && (
                  <div>
                    <Label>Senha</Label>
                    <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required minLength={6} autoComplete="current-password" />
                  </div>
                )}
              </>
            ) : (
              <div>
                <Label>Código do autenticador (TOTP)</Label>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  required
                />
              </div>
            )}
            {mode === "login" &&
            <div className="flex justify-end">
                <button
                type="button"
                onClick={() => setMode("forgot")}
                className="text-xs text-primary hover:underline">
                
                  Esqueci minha senha
                </button>
              </div>
            }
            {/* O aceite dos termos é pedido no primeiro acesso pelo
                TermsAcceptanceBanner, dentro do aplicativo. */}
            <Button type="submit" className="w-full" disabled={loading || (mode === "mfa" && totpCode.length !== 6)}>
              {loading ? "Aguarde..." : mode === "login" ? "Entrar" : mode === "mfa" ? "Verificar código" : "Enviar Link de Recuperação"}
            </Button>

          </form>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (installPrompt) {
                handleInstallClick();
              } else {
                window.location.href = "/install";
              }
            }}
            className="w-full mt-4 gap-2"
          >
            <Download className="w-4 h-4" />
            Instalar App
          </Button>
          <div className="mt-4 text-center">
            {mode === "forgot" || mode === "mfa" ? (
              <button
                type="button"
                onClick={async () => {
                  if (mode === "mfa") await supabase.auth.signOut().catch(() => {});
                  setTotpCode("");
                  setMfaFactorId(null);
                  setMode("login");
                }}
                className="text-sm text-primary hover:underline"
              >
                Voltar ao login
              </button>
            ) : (
              /* No lugar do "Cadastre-se": quem chega aqui sem conta precisa
                 saber a quem pedir, senão fica sem link e sem saída. */
              <p className="text-xs text-muted-foreground">
                O acesso é liberado pelo administrador da empresa.
              </p>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-border flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <Link to="/termos" className="hover:text-primary hover:underline">Termos de Uso</Link>
            <span>·</span>
            <Link to="/privacidade" className="hover:text-primary hover:underline">Política de Privacidade</Link>
          </div>

        </CardContent>
      </Card>

      <InstallBanner />
    </div>);

}
