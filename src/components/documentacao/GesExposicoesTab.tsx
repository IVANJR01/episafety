import React, { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { useNucleoMestreSst } from "@/hooks/useNucleoMestreSst";
import { setoresDoGrupo, nomeDoGrupo, ordenarPorCodigoGes } from "@/lib/sstEstrutura";
import { useNavigate } from "react-router-dom";
import { Plus, Edit2, Trash2, ListTree } from "lucide-react";
import { GesFormDialog } from "./GesFormDialog";

/**
 * Cadastro dos Grupos de Exposição Similar (GES).
 *
 * Esta tela tinha três abas — "Grupos", "Riscos" e "Exposições". As duas
 * últimas gravavam a MESMA tabela (`sst_exposicoes`) pelo mesmo `saveExposicao`,
 * e essa tabela não é lida por nenhum documento: o inventário do PGR vive em
 * `pgr_inventario_itens`, editado no assistente do PGR. Ou seja, o risco
 * digitado aqui não chegava a lugar nenhum — era uma tela que parecia
 * alimentar o PGR e não alimentava.
 *
 * A aba "Riscos" ainda trazia um botão "Gerar Exemplo Base" que INSERIA
 * dados inventados no banco de produção, contrariando a regra de não criar
 * riscos/agentes de exemplo em produção.
 *
 * Sobrou o que só existe aqui e é usado de fato: o cadastro dos grupos.
 * Nenhuma tabela foi removida do banco; apenas a duplicidade saiu da tela.
 */
/*
 * Quantos trabalhadores o GES tem — NR-01, item 1.5.7.3.2 "e".
 *
 * Dois nomes de campo porque o recurso foi escrito duas vezes em paralelo:
 * `quantidade_trabalhadores` e `trabalhadores`. O que já está gravado continua
 * sendo lido; o que se grava daqui para a frente é `trabalhadores`, que é a
 * coluna de sst_ges. Ler os dois evita que um cadastro feito ontem apareça
 * vazio hoje.
 */
function nTrabalhadores(ges?: any): number | null {
  const v = ges?.trabalhadores ?? ges?.quantidade_trabalhadores ?? ges?.trabalhadores_expostos ?? ges?.qtd_trabalhadores;
  return v === undefined || v === null || v === "" ? null : Number(v);
}

export function GesExposicoesTab() {
  const { gesList, deleteGes, funcoes, setores, gheFuncoes, gheSetores } = useNucleoMestreSst();
  const navigate = useNavigate();

  /** Funções de cada grupo, pelo vínculo real (ghe_funcoes.funcao_id). */
  const funcoesDoGes = (gesId: string) => {
    const ids = new Set(
      (gheFuncoes as any[]).filter((v) => v.ghe_id === gesId && v.funcao_id).map((v) => v.funcao_id),
    );
    return funcoes.filter((f: any) => ids.has(f.id));
  };
  /**
   * Os setores do grupo, tirados das funções que estão nele. O vínculo
   * `ghe_setores` fica de reserva para o grupo que ainda não tem função:
   * sem ela, o PGR sairia com "não declarado".
   */
  const setoresDoGes = (gesId: string): string[] => {
    const daFuncao = funcoesDoGes(gesId).map((f: any) => ({
      setorNome: setores.find((s: any) => s.id === f.setor_id)?.nome ?? null,
    }));
    const v = (gheSetores as any[]).find((x) => x.ghe_id === gesId);
    const reserva = v ? (setores.find((s: any) => s.id === v.setor_id)?.nome ?? v.nome ?? null) : null;
    return setoresDoGrupo(daFuncao, reserva);
  };

  /** Em ordem de código: 01, 02, 03… — a mesma ordem da lista de Setores. */
  const gruposOrdenados = useMemo(
    () => ordenarPorCodigoGes(
      gesList as any[],
      (id) => (gesList as any[]).find((g: any) => g.id === id)?.codigo,
    ),
    [gesList],
  );

  /** O nome exibido: do setor, quando ninguém deu nome próprio ao grupo. */
  const nomeDoGes = (ges: any): string =>
    nomeDoGrupo({ armazenado: ges?.nome, codigo: ges?.codigo, setores: setoresDoGes(ges?.id) });

  const [formulario, setFormulario] = useState<{ aberto: boolean; ges: any | null }>({ aberto: false, ges: null });
  const [confirmarExclusao, setConfirmarExclusao] = useState<{ id: string; nome: string } | null>(null);

  /**
   * Uma pendência por grupo, a mais grave. O cartão antigo empilhava até três
   * selos e dois parágrafos de aviso; para saber o que falta basta um.
   */
  const pendencia = (ges: any): { texto: string; classe: string; dica: string } | null => {
    if (funcoesDoGes(ges.id).length === 0) {
      return { texto: "Sem funções", classe: "bg-red-50 text-red-700 border-red-200",
        dica: "Sem funções o grupo não entra no quadro de EPIs do PGR." };
    }
    if (nTrabalhadores(ges) == null) {
      return { texto: "Falta nº de trabalhadores", classe: "bg-amber-50 text-amber-800 border-amber-200",
        dica: "Exigência da NR-01: sem o número, o PGR sai com \"não informado\"." };
    }
    const nSetores = setoresDoGes(ges.id).length;
    if (nSetores > 1) {
      return { texto: `${nSetores} setores`, classe: "bg-amber-50 text-amber-800 border-amber-200",
        dica: "Reúne funções de setores diferentes. Se não foi de propósito, confira as funções." };
    }
    return null;
  };

  const resumo = useMemo(() => {
    const semFuncao = (gesList as any[]).filter((g) => funcoesDoGes(g.id).length === 0).length;
    const semNumero = (gesList as any[]).filter((g) => nTrabalhadores(g) == null).length;
    return { semFuncao, semNumero };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gesList, gheFuncoes, funcoes]);

  const MAX_CHIPS = 4;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-foreground flex items-center gap-2">
            Grupos de exposição
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {gesList.length}
            </span>
          </h3>
          {(resumo.semFuncao > 0 || resumo.semNumero > 0) && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {[
                resumo.semFuncao > 0 && `${resumo.semFuncao} sem funções`,
                resumo.semNumero > 0 && `${resumo.semNumero} sem nº de trabalhadores`,
              ].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <Button onClick={() => setFormulario({ aberto: true, ges: null })} size="sm">
          <Plus className="w-4 h-4 mr-1" /> Novo grupo
        </Button>
      </div>

      {gesList.length === 0 ? (
        <Card className="border-dashed p-10 text-center text-sm text-muted-foreground">
          Nenhum grupo ainda. Clique em “Novo grupo” e marque as funções com a mesma exposição.
        </Card>
      ) : (
        <Card className="divide-y overflow-hidden">
          {gruposOrdenados.map((ges: any) => {
            const lista = funcoesDoGes(ges.id);
            const p = pendencia(ges);
            const n = nTrabalhadores(ges);
            return (
              <div key={ges.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-primary">{ges.codigo}</span>
                    <span className="font-semibold text-foreground break-words">{nomeDoGes(ges)}</span>
                    {p && (
                      <Badge variant="outline" className={`text-[11px] font-normal ${p.classe}`} title={p.dica}>
                        {p.texto}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {lista.length} {lista.length === 1 ? "função" : "funções"}
                    {n != null && <> · {n} {n === 1 ? "trabalhador" : "trabalhadores"}</>}
                  </p>
                  {lista.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {lista.slice(0, MAX_CHIPS).map((f: any) => (
                        <span key={f.id} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground">{f.nome}</span>
                      ))}
                      {lista.length > MAX_CHIPS && (
                        <button
                          type="button" className="rounded px-1.5 py-0.5 text-[11px] text-primary hover:underline"
                          onClick={() => setFormulario({ aberto: true, ges })}
                        >
                          +{lista.length - MAX_CHIPS}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {/* Funções, riscos e EPIs deste GES — é o único lugar onde
                      ghe_riscos é editado, e o PGR, o quadro de EPIs e o ASO
                      leem dali. */}
                  <Button
                    variant="outline" size="sm" className="h-8 gap-1.5 text-xs"
                    onClick={() => navigate(`/cadastro/ghe/${ges.id}/estrutura`)}
                  >
                    <ListTree className="h-3.5 w-3.5" /> Riscos e EPIs
                  </Button>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0" title="Editar grupo" aria-label="Editar grupo"
                    onClick={() => setFormulario({ aberto: true, ges })}>
                    <Edit2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0" title="Excluir grupo" aria-label="Excluir grupo"
                    onClick={() => setConfirmarExclusao({ id: ges.id, nome: nomeDoGes(ges) })}>
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      <GesFormDialog
        open={formulario.aberto}
        ges={formulario.ges}
        onOpenChange={(aberto) => setFormulario((f) => ({ ...f, aberto }))}
      />

      <AlertDialog
        open={!!confirmarExclusao}
        onOpenChange={(aberto) => { if (!aberto) setConfirmarExclusao(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir “{confirmarExclusao?.nome}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Se houver trabalhadores ligados a este grupo, a exclusão é recusada —
              mova-os para outro grupo antes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={async () => {
                const alvo = confirmarExclusao;
                setConfirmarExclusao(null);
                if (alvo) {
                  try { await deleteGes(alvo.id); } catch (err) { console.error(err); }
                }
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
