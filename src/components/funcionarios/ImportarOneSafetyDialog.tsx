/*
 * "Importar do OneSafety": traz os trabalhadores do CSV exportado pelo
 * OneSafety (backup-trabalhador.csv) para a empresa ativa.
 *
 * Mostra a prévia antes de gravar — quantos são novos, quantos já existem e
 * só vão ganhar dados que faltam, quantos vêm sem CPF. Ninguém é duplicado e
 * nenhum dado já cadastrado é sobrescrito. Regras em src/lib/importarOneSafety.ts.
 */
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { CheckCircle2, FileUp, Loader2, UserPlus, UserCheck, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import {
  ehArquivoOneSafety, juntarPessoas, lerCsv, linhasOneSafety, planejarImportacao,
  type FuncionarioExistente, type PlanoImportacao,
} from "@/lib/importarOneSafety";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  empresaId: string | null;
  /** Arquivo já escolhido no "Importar" comum (reconhecido como OneSafety). */
  arquivoInicial?: File | null;
  existentes: FuncionarioExistente[];
  onConcluido: () => void | Promise<unknown>;
}

const LOTE = 200;

export default function ImportarOneSafetyDialog({ open, onOpenChange, empresaId, arquivoInicial, existentes, onConcluido }: Props) {
  const { toast } = useToast();
  const arquivo = useRef<HTMLInputElement>(null);
  const [plano, setPlano] = useState<PlanoImportacao | null>(null);
  const [resumo, setResumo] = useState<{ pessoas: number; linhas: number } | null>(null);
  const [gravando, setGravando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [resultado, setResultado] = useState<{ novos: number; atualizados: number; falhas: number } | null>(null);

  const fechar = (v: boolean) => {
    if (gravando) return;
    if (!v) { setPlano(null); setResumo(null); setResultado(null); setProgresso(0); }
    onOpenChange(v);
  };

  const lerArquivo = async (f: File) => {
    try {
      const linhas = lerCsv(await f.text());
      if (!ehArquivoOneSafety(linhas)) {
        toast({ title: "Arquivo não reconhecido", description: "Use o arquivo CSV de trabalhadores exportado do sistema anterior.", variant: "destructive" });
        return;
      }
      const registros = linhasOneSafety(linhas);
      const pessoas = juntarPessoas(registros);
      setResumo({ pessoas: pessoas.length, linhas: registros.length });
      setPlano(planejarImportacao(pessoas, existentes));
      setResultado(null);
    } catch (e: any) {
      toast({ title: "Não foi possível ler o arquivo", description: e?.message, variant: "destructive" });
    }
  };

  useEffect(() => {
    if (open && arquivoInicial) void lerArquivo(arquivoInicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, arquivoInicial]);

  const importar = async () => {
    if (!plano || !empresaId) return;
    if (!navigator.onLine) {
      toast({ title: "Sem internet", description: "A importação precisa de conexão.", variant: "destructive" });
      return;
    }
    setGravando(true);
    setProgresso(0);
    let novos = 0, atualizados = 0, falhas = 0;
    const total = plano.novos.length + plano.atualizar.length || 1;
    try {
      for (let i = 0; i < plano.novos.length; i += LOTE) {
        const lote = plano.novos.slice(i, i + LOTE).map((p) => ({
          nome: p.nome, cpf: p.cpf, cargo: p.cargo, matricula: p.matricula,
          data_admissao: p.data_admissao, data_nascimento: p.data_nascimento,
          pis: p.pis, cbo: p.cbo, empresa_id: empresaId,
        }));
        const { error } = await (supabase.from as any)("funcionarios").insert(lote);
        if (error) falhas += lote.length; else novos += lote.length;
        setProgresso(Math.round(((novos + falhas) / total) * 100));
      }
      for (const a of plano.atualizar) {
        const { error } = await (supabase.from as any)("funcionarios").update(a.campos).eq("id", a.id);
        if (error) falhas++; else atualizados++;
        setProgresso(Math.round(((novos + atualizados + falhas) / total) * 100));
      }
    } finally {
      setGravando(false);
      setProgresso(100);
      setResultado({ novos, atualizados, falhas });
      await onConcluido();
    }
    toast({
      title: falhas ? "Importação concluída com falhas" : "Importação concluída",
      description: `${novos} novo(s), ${atualizados} atualizado(s)${falhas ? `, ${falhas} com erro` : ""}.`,
      variant: falhas ? "destructive" : undefined,
    });
  };

  const Cartao = ({ icone: Icone, valor, rotulo, cor }: { icone: any; valor: number; rotulo: string; cor: string }) => (
    <div className="rounded-lg border p-3">
      <div className={`flex items-center gap-1.5 text-2xl font-bold ${cor}`}><Icone className="h-5 w-5" />{valor}</div>
      <p className="mt-0.5 text-xs text-muted-foreground">{rotulo}</p>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar colaboradores</DialogTitle>
          <DialogDescription>
            Arquivo de outro sistema reconhecido. Os colaboradores vão para a empresa ativa. Você vê a prévia antes de gravar; ninguém é duplicado e nenhum dado já cadastrado é sobrescrito.
          </DialogDescription>
        </DialogHeader>

        <input ref={arquivo} type="file" accept=".csv,text/csv" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void lerArquivo(f); e.target.value = ""; }} />

        {!plano && (
          <button type="button" onClick={() => arquivo.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-sm text-muted-foreground hover:border-primary/50 hover:bg-primary/5">
            <FileUp className="h-8 w-8" />
            <span className="font-medium text-foreground">Escolher o arquivo</span>
            <span>CSV de trabalhadores exportado do sistema anterior</span>
          </button>
        )}

        {plano && resumo && !resultado && (
          <div className="space-y-4">
            <p className="text-sm">
              <strong>{resumo.linhas}</strong> linhas no arquivo = <strong>{resumo.pessoas}</strong> pessoas
              <span className="text-muted-foreground"> (o arquivo repete a pessoa em cada projeto em que trabalhou).</span>
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Cartao icone={UserPlus} valor={plano.novos.length} rotulo="Novos (serão cadastrados)" cor="text-green-600" />
              <Cartao icone={UserCheck} valor={plano.atualizar.length} rotulo="Já cadastrados: completar dados" cor="text-blue-600" />
              <Cartao icone={CheckCircle2} valor={plano.iguais} rotulo="Já cadastrados e completos" cor="text-muted-foreground" />
              <Cartao icone={AlertTriangle} valor={plano.semCpf} rotulo="Sem CPF no arquivo" cor="text-amber-600" />
            </div>
            {plano.semCpf > 0 && (
              <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                {plano.semCpf} pessoa(s) vieram sem CPF válido no arquivo. Entram pelo nome e ficam para completar o CPF depois — sem ele, não dá para gerar a Ficha de EPI com segurança.
              </p>
            )}
            {plano.novos.length > 0 && (
              <div className="max-h-56 overflow-y-auto rounded-md border text-xs">
                <table className="w-full">
                  <thead className="sticky top-0 bg-muted"><tr><th className="p-1.5 text-left">Nome</th><th className="p-1.5 text-left">Cargo</th><th className="p-1.5 text-left">Admissão</th></tr></thead>
                  <tbody>
                    {plano.novos.slice(0, 100).map((p, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-1.5">{p.nome}{!p.cpf && <span className="ml-1 text-amber-600">(sem CPF)</span>}</td>
                        <td className="p-1.5">{p.cargo || "—"}</td>
                        <td className="p-1.5">{p.data_admissao ? p.data_admissao.split("-").reverse().join("/") : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {plano.novos.length > 100 && <p className="p-1.5 text-center text-muted-foreground">… e mais {plano.novos.length - 100}</p>}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Todos entram como ativos. Quem já saiu da empresa pode ser desligado depois, na própria lista.</p>
            {gravando && <Progress value={progresso} />}
          </div>
        )}

        {resultado && (
          <div className="space-y-2 rounded-lg border p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-5 w-5 text-green-600" />Importação concluída</p>
            <p>{resultado.novos} cadastrado(s), {resultado.atualizados} atualizado(s){resultado.falhas ? `, ${resultado.falhas} com erro` : ""}.</p>
          </div>
        )}

        <DialogFooter className="gap-2">
          {plano && !resultado && (
            <>
              <Button variant="outline" disabled={gravando} onClick={() => { setPlano(null); setResumo(null); }}>Escolher outro arquivo</Button>
              <Button disabled={gravando || (plano.novos.length + plano.atualizar.length === 0)} onClick={() => void importar()}>
                {gravando ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Importando… {progresso}%</> : `Importar ${plano.novos.length + plano.atualizar.length}`}
              </Button>
            </>
          )}
          {(resultado || !plano) && <Button variant="outline" onClick={() => fechar(false)}>Fechar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
