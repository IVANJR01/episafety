import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import {
  clearPasswordRecoveryPending,
  hasRecoveryAmr,
  isPasswordRecoveryPending,
  markPasswordRecoveryPending,
} from "@/lib/authState";

export default function ResetPassword() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [isRecovery, setIsRecovery] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const { toast } = useToast();
  const navigate = useNavigate();
  const { isPasswordRecovery: contextRecovery, clearPasswordRecovery } = useAuth();

  useEffect(() => {
    if (contextRecovery) {
      setIsRecovery(true);
      setChecking(false);
    }
  }, [contextRecovery]);

  useEffect(() => {
    let mounted = true;
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));

    const err = hashParams.get("error") || searchParams.get("error");
    const errCode = hashParams.get("error_code") || searchParams.get("error_code");
    const typeParam = hashParams.get("type") || searchParams.get("type");
    const codeParam = searchParams.get("code");
    const tokenHashParam = searchParams.get("token_hash");
    const hasRecoverySignal =
      contextRecovery ||
      isPasswordRecoveryPending() ||
      typeParam === "recovery" ||
      Boolean(codeParam) ||
      (Boolean(tokenHashParam) && typeParam === "recovery");

    if (err || errCode) {
      clearPasswordRecoveryPending();
      const msg =
        errCode === "otp_expired"
          ? "Este link de recuperação expirou ou já foi utilizado. Solicite um novo link na tela de login."
          : "Link de recuperação inválido ou recusado. Solicite um novo link na tela de login.";
      setRecoveryError(msg);
      setIsRecovery(false);
      setChecking(false);
      return;
    }

    const isValidRecoverySession = (session: { access_token?: string } | null | undefined) => {
      if (!session) return false;
      return (
        hasRecoverySignal ||
        isPasswordRecoveryPending() ||
        hasRecoveryAmr(session.access_token)
      );
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === "PASSWORD_RECOVERY" && session) {
        markPasswordRecoveryPending();
        setIsRecovery(true);
        setChecking(false);
      } else if (isValidRecoverySession(session) && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        markPasswordRecoveryPending();
        setIsRecovery(true);
        setChecking(false);
      }
    });

    (async () => {
      try {
        const initial = await supabase.auth.getSession();
        let currentSession = initial.data?.session ?? null;

        // Só troca code/token_hash se o GoTrueClient ainda não tiver estabelecido sessão no boot.
        if (!currentSession && codeParam && typeof (supabase.auth as any).exchangeCodeForSession === "function") {
          const { data: exData, error: exErr } = await (supabase.auth as any).exchangeCodeForSession(codeParam);
          if (exErr && mounted) {
            setRecoveryError("Este link de recuperação expirou ou é inválido. Solicite um novo link.");
            setChecking(false);
            return;
          }
          currentSession = exData?.session ?? (await supabase.auth.getSession()).data?.session ?? null;
        } else if (!currentSession && tokenHashParam && typeParam === "recovery" && typeof (supabase.auth as any).verifyOtp === "function") {
          const { data: otpData, error: otpErr } = await (supabase.auth as any).verifyOtp({
            token_hash: tokenHashParam,
            type: "recovery",
          });
          if (otpErr && mounted) {
            setRecoveryError("Este link de recuperação expirou ou é inválido. Solicite um novo link.");
            setChecking(false);
            return;
          }
          currentSession = otpData?.session ?? (await supabase.auth.getSession()).data?.session ?? null;
        }

        if (!mounted) return;
        if (isValidRecoverySession(currentSession)) {
          markPasswordRecoveryPending();
          setIsRecovery(true);
        }
      } finally {
        if (mounted) setChecking(false);
      }
    })();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [contextRecovery]);

  const passwordRules = useMemo(() => [
    { label: "Mínimo 8 caracteres", valid: password.length >= 8 },
    { label: "Letra maiúscula", valid: /[A-Z]/.test(password) },
    { label: "Letra minúscula", valid: /[a-z]/.test(password) },
    { label: "Número", valid: /[0-9]/.test(password) },
    { label: "Caractere especial (!@#$%...)", valid: /[^A-Za-z0-9]/.test(password) },
  ], [password]);

  const allRulesValid = passwordRules.every(r => r.valid);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRecovery) {
      toast({ title: "Sessão de recuperação inválida", variant: "destructive" });
      return;
    }
    if (!allRulesValid) {
      toast({ title: "A senha não atende todos os requisitos", variant: "destructive" });
      return;
    }
    if (password !== confirmPassword) {
      toast({ title: "As senhas não coincidem", variant: "destructive" });
      return;
    }

    setLoading(true);
    try {
      // Check if we have a valid session first
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({ 
          title: "Sessão expirada", 
          description: "Solicite um novo link de recuperação na tela de login.", 
          variant: "destructive" 
        });
        setLoading(false);
        return;
      }

      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error("Tempo limite excedido. Tente novamente.")), 15000)
      );
      
      const updatePromise = supabase.auth.updateUser({ password });
      const { error } = await Promise.race([updatePromise, timeoutPromise]) as any;
      
      if (error) throw error;
      clearPasswordRecovery();
      // Encerra sessões anteriores em outros dispositivos após a troca de senha.
      await supabase.auth.signOut({ scope: "others" }).catch(() => {});
      toast({ title: "Senha atualizada com sucesso!" });
      navigate("/");
    } catch (error: any) {
      const msg = error instanceof Error ? error.message : String(error ?? "");
      const safeDesc = /expired|invalid|token|session/i.test(msg)
        ? "O link de recuperação expirou ou já foi utilizado. Solicite um novo link."
        : msg || "Não foi possível atualizar a senha.";
      toast({ title: "Erro ao atualizar senha", description: safeDesc, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center">
            <p className="text-muted-foreground">Verificando link de recuperação...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!isRecovery || recoveryError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center space-y-4">
            <p className="text-muted-foreground">
              {recoveryError || "Link de recuperação inválido ou expirado."}
            </p>
            <p className="text-sm text-muted-foreground">Use o botão "Esqueci minha senha" na tela de login para solicitar um novo link.</p>
            <Button onClick={() => navigate("/")} variant="outline">Voltar ao login</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-4">
          <img alt="SafetySoluções" className="mx-auto w-32 h-32 object-contain" src="/marca/logo-256.webp" />
          <div>
            <CardTitle className="text-2xl">Nova Senha</CardTitle>
            <p className="text-sm text-muted-foreground mt-1">Digite sua nova senha</p>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label>Nova Senha</Label>
              <PasswordInput value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" required autoComplete="new-password" />
              {password.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {passwordRules.map((rule) => (
                    <li key={rule.label} className="flex items-center gap-2 text-xs">
                      {rule.valid ? (
                        <Check className="w-3.5 h-3.5 text-green-600" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-destructive" />
                      )}
                      <span className={rule.valid ? "text-green-600" : "text-muted-foreground"}>
                        {rule.label}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <Label>Confirmar Senha</Label>
              <PasswordInput value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="••••••••" required autoComplete="new-password" />
              {confirmPassword.length > 0 && confirmPassword !== password && (
                <p className="text-xs text-destructive mt-1 flex items-center gap-1">
                  <X className="w-3.5 h-3.5" /> As senhas não coincidem
                </p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={loading || !allRulesValid || password !== confirmPassword}>
              {loading ? "Atualizando..." : "Atualizar Senha"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
