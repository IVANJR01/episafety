import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Plus, Pencil, Trash2, Search, AlertTriangle, ArrowDownToLine, Eye, EyeOff, Download, Upload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import InventarioItemDialog from "./InventarioItemDialog";
import ImportarInventarioDialog from "./ImportarInventarioDialog";
import { dadosDoPgr } from "@/lib/documentos/buscarDados";
import { numeroDoGes } from "@/lib/codigoGesNumaLinha";
import { gerarPlanilhaBlob, nomePlanilha } from "@/lib/documentos/gerarPlanilha";
import {
  classificarRisco, classeLabel, CLASSE_LABEL, CLASSE_TEXT,
  CLASSES_ORDENADAS, GRUPO_LABEL, PgrClasse, corDoGrupo, corDaClasse,
} from "@/lib/pgrMatriz";
import { isEditavel, PgrStatus } from "@/lib/pgrTypes";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { candidatosDeGes, indexarVinculos, type AlvoVinculo } from "@/lib/pgrGesVinculo";
import { descreverAmbiente, descreverProcesso, nomesUnicos } from "@/lib/sstEstrutura";
import { ordenarInventario, alcanceDoBloco, abreBloco } from "@/lib/inventarioOrdem";
import { resumoDeAgentesPorGes } from "@/lib/inventarioAgentes";
import { exposicaoDoInventario } from "@/lib/exposicaoDoInventario";

/** Linha de pgr_levantamento_preliminar, na forma que esta tela consome. */
interface Levantado {
  id: string;
  grupo: string;
  perigo_descricao: string;
  fonte_circunstancia?: string | null;
  possiveis_lesoes?: string | null;
  trabalhadores_expostos?: string | null;
  medidas_existentes?: string | null;
  setor_id?: string | null;
  ges_id?: string | null;
  ges?: { id: string; codigo: string; nome: string } | null;
  /** 'avaliacao_aprofundada' | 'tratado_diretamente' | 'nao_identificado'. */
  tratamento?: string | null;
  /** Preenchido quando o perigo já virou item — é o que encerra a pendência. */
  inventario_item_id?: string | null;
}

const NA = "N.A";
const val = (v: any) => (v === null || v === undefined || v === "" ? NA : v);

/**
 * Colunas de contexto — ambiente, setor e GES — congeladas à esquerda.
 *
 * São 17 colunas contra pouco mais de 1300px de tela: rolar de lado é
 * inevitável neste formato, que é o mesmo do documento emitido. O que dá para
 * evitar é rolar de ida **e volta** — sem o contexto preso, chegar na
 * classificação faz perder de vista de qual setor e GES é a linha, e obriga a
 * voltar para conferir.
 *
 * O fundo precisa ser opaco. Com cor translúcida (`bg-amber-50/60`) o conteúdo
 * que passa por baixo durante a rolagem aparece através da célula.
 */
const CTX_TH = "p-1.5 text-left border border-amber-400 sticky top-0 z-50 bg-amber-200";

/**
 * Títulos girados das colunas estreitas, com teto de altura.
 *
 * Cada título girado era uma linha só, sem quebra. O mais comprido —
 * "Atenuação / fator de proteção" — esticava o cabeçalho inteiro até
 * ~175 px, e como o cabeçalho fica preso no topo da tabela ao rolar, ele
 * cobria quase metade da área visível num notebook: sobravam duas linhas
 * de risco à mostra.
 *
 * Com o teto, o título quebra em duas linhas verticais e o cabeçalho cai
 * para menos da metade da altura. No modo vertical, a "altura" é o
 * comprimento da linha — por isso o teto vai em maxHeight.
 */
const ROTULO_GIRADO: CSSProperties = {
  writingMode: "vertical-rl",
  transform: "rotate(180deg)",
  maxHeight: 78,
};
const ROTULO_GIRADO_CLASSE = "mx-auto whitespace-normal leading-tight text-center";
const AMBAR_CHAPADO = "bg-[#fffbeb]";

export default function InventarioTab({
  pgrId, empresaId, status, canEdit,
}: {
  pgrId: string; empresaId: string; status: PgrStatus; canEdit: boolean;
}) {
  const qc = useQueryClient();
  const editavel = isEditavel(status) && canEdit;
  const [busca, setBusca] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editGroupIds, setEditGroupIds] = useState<string[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [importarModalOpen, setImportarModalOpen] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [delState, setDelState] = useState<{ ids: string[]; setores: string[] } | null>(null);
  const [preencher, setPreencher] = useState<Record<string, string> | null>(null);
  const [busyTrazer, setBusyTrazer] = useState(false);
  /** Qual perigo do levantamento o diálogo está trazendo — para fechar a
      pendência no vínculo depois que o item for criado. */
  const [trazendoDe, setTrazendoDe] = useState<string | null>(null);

  const handleExportarOficial = async () => {
    try {
      setExportando(true);
      toast.info("Gerando planilha oficial de SST (3 abas)...");
      const dados = await dadosDoPgr(pgrId, empresaId);
      const blob = await gerarPlanilhaBlob(dados);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nomePlanilha(dados);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Planilha oficial gerada com sucesso!");
    } catch (err: any) {
      toast.error("Erro ao gerar planilha: " + (err.message || err));
    } finally {
      setExportando(false);
    }
  };

  /**
   * Colunas de detalhe (limite de exposição, intensidade, técnica utilizada,
   * atenuação) escondidas por padrão.
   *
   * Elas só se aplicam a risco medido instrumentalmente — num levantamento
   * qualitativo saem todas "N.A" — e custam 400px de rolagem horizontal numa
   * planilha que já passa de 1700px. Nada foi removido: o Excel e o PDF
   * continuam saindo com o formato completo, que é o que o documento exige.
   */
  const [detalhes, setDetalhes] = useState(true);

  const { data: itens = [], isLoading } = useQuery({
    queryKey: ["pgr-inventario", pgrId, "v2-ambiente"],
    queryFn: async () => {
      const { data } = await (supabase.from as any)("pgr_inventario_itens")
        .select("*, ghe:ghe_id(id, codigo, nome, descricao_ambiente, ambiente, setor, processo, funcoes:ghe_funcoes(nome_funcao))")
        .eq("pgr_id", pgrId).order("created_at", { ascending: false });
      return data || [];
    },
    staleTime: 0,
  });

  /**
   * Perigos levantados na etapa 5 que ainda não viraram item do inventário.
   *
   * As duas telas pediam as mesmas seis informações. Sem esta ponte, quem
   * levantasse o perigo na etapa 5 digitava tudo de novo aqui.
   */
  const { data: levantados = [] } = useQuery<Levantado[]>({
    queryKey: ["pgr-levantamento-pendente", pgrId],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase.from as any)("pgr_levantamento_preliminar")
        .select("*, ges:ges_id(id, codigo, nome)")
        .eq("pgr_id", pgrId).order("created_at", { ascending: false });
      return (data || []) as Levantado[];
    },
    staleTime: 0,
  });

  const clean = (v: any) => {
    const s = (v ?? "").toString().trim();
    return s && s.toUpperCase() !== "N.A" && s.toUpperCase() !== "N/A" ? s : "";
  };

  /**
   * A estrutura da empresa — é ela que diz a qual GES um item pertence.
   *
   * `ghe_id` é opcional no item do inventário, e sempre foi: linha trazida do
   * levantamento preliminar sem grupo escolhido, ou criada antes de o GES
   * existir, nasce sem vínculo e imprime "N.A" na coluna GES. Só que a
   * informação existe do outro lado — o setor e as funções da linha estão
   * cadastrados dentro de um grupo. Faltava alguém cruzar as duas pontas.
   */
  const { data: vinculos } = useQuery({
    queryKey: ["pgr-inventario-vinculos", empresaId],
    enabled: !!empresaId,
    staleTime: 30_000,
    queryFn: async () => {
      const t = (n: string, cols = "*") =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase.from as any)(n).select(cols).eq("empresa_id", empresaId);
      const [ges, gSet, gFun, setores, funcoes, nucleo, ambientes, processos] = await Promise.all([
        t("ghe_ges", "id, codigo, nome, status"),
        t("ghe_setores", "ghe_id, nome, setor_id, ativo"),
        t("ghe_funcoes", "ghe_id, nome_funcao, funcao_id, status"),
        t("sst_setores", "*"),
        t("sst_funcoes", "id, nome, setor_id"),
        t("sst_ges", "id"),
        t("sst_ambientes", "*"),
        t("sst_processos", "*"),
      ]);
      return {
        ges: (ges.data || []) as { id: string; codigo: string; nome: string; status?: string }[],
        gheSetores: (gSet.data || []) as { ghe_id: string; nome?: string; setor_id?: string | null; ativo?: boolean }[],
        gheFuncoes: (gFun.data || []) as { ghe_id: string; nome_funcao?: string; funcao_id?: string | null; status?: string }[],
        setores: (setores.data || []) as { id: string; nome: string; ambiente_id?: string | null }[],
        funcoes: (funcoes.data || []) as { id: string; nome: string; setor_id?: string | null }[],
        nucleoIds: new Set<string>(((nucleo.data || []) as { id: string }[]).map((g) => g.id)),
        ambientes: (ambientes.data || []) as { id: string; nome: string }[],
        processos: (processos.data || []) as { id: string; nome: string; setor_id?: string | null }[],
      };
    },
  });

  /** Índice nome→grupo, montado uma vez por carga da estrutura. */
  const indice = useMemo(() => (vinculos ? indexarVinculos(vinculos) : null), [vinculos]);

  /** Os grupos possíveis para uma linha órfã. Vazio enquanto a estrutura carrega. */
  const candidatosDe = useMemo(
    () => (alvo: AlvoVinculo) => (indice ? candidatosDeGes(indice, alvo) : []),
    [indice],
  );

  const codigoDoGes = (id: string) =>
    vinculos?.ges.find((g) => g.id === id)?.codigo || "";

  /**
   * O "onde" da linha, a partir do grupo: setor, ambiente, processo e funções.
   *
   * É a mesma derivação que o diálogo de item faz quando alguém escolhe o GES
   * na mão. Repetir aqui é o que permite a importação em lote nascer completa,
   * em vez de gerar linhas que só têm o perigo e imprimem N.A no resto.
   */
  const contextoDoGes = (gesId: string) => {
    if (!gesId || !vinculos) return { setor: "", ambiente: "", processo: "", funcoes: [] as string[] };
    const vinc = vinculos.gheSetores.find((x) => x.ghe_id === gesId && x.setor_id);
    const idsFuncoes = new Set(
      vinculos.gheFuncoes.filter((x) => x.ghe_id === gesId && x.funcao_id).map((x) => x.funcao_id),
    );
    const funcoesDoGes = vinculos.funcoes.filter((f) => idsFuncoes.has(f.id));
    // Sem vínculo explícito, cai no setor das funções: grupos criados antes de
    // ghe_setores existir não têm a linha, e ficariam sem setor à toa.
    const setor = vinc
      ? vinculos.setores.find((s) => s.id === vinc.setor_id)
      : vinculos.setores.find((s) => s.id === funcoesDoGes.find((f) => f.setor_id)?.setor_id);
    const amb = setor ? vinculos.ambientes.find((a) => a.id === (setor as any).ambiente_id) : undefined;
    const proc = setor ? vinculos.processos.find((p) => p.setor_id === setor.id) : undefined;
    return {
      setor: setor?.nome || "",
      ambiente: descreverAmbiente(amb as any) || "",
      processo: descreverProcesso(proc as any) || "",
      funcoes: funcoesDoGes.map((f) => f.nome),
    };
  };

  /** Itens sem GES, já com o(s) grupo(s) que a estrutura sugere. */
  const orfaos = useMemo(
    () => (itens as any[]).filter((i) => !i.ghe_id)
      .map((i) => ({
        item: i,
        cand: candidatosDe({
          setor: i.setor,
          funcoes: Array.isArray(i.funcoes_snapshot) ? i.funcoes_snapshot : [],
        }),
      })),
    [itens, candidatosDe],
  );

  /**
   * Vincula sozinho o que tem resposta única.
   *
   * Deixar a linha "N.A" esperando alguém reabrir e escolher o grupo à mão é
   * pedir para o PGR sair com buraco: o GES é quem responde pelo risco no
   * documento. Quando a estrutura aponta um único grupo possível, o vínculo é
   * gravado e a tela avisa o que fez — nada é adivinhado em silêncio.
   *
   * A trava por id evita repetir a tentativa a cada renderização quando a
   * gravação falha (PGR bloqueado, permissão, rede).
   */
  const jaTentado = useRef(new Set<string>());
  useEffect(() => {
    if (!editavel || !vinculos) return;
    const ligar = orfaos.filter((o) => o.cand.length === 1 && !jaTentado.current.has(o.item.id));
    if (!ligar.length) return;
    ligar.forEach((o) => jaTentado.current.add(o.item.id));

    void (async () => {
      const porGes = new Map<string, string[]>();
      ligar.forEach((o) => {
        const g = o.cand[0];
        porGes.set(g, [...(porGes.get(g) || []), o.item.id]);
      });
      let ligados = 0;
      const codigos: string[] = [];
      for (const [gesId, ids] of porGes) {
        // ges_id só quando o grupo existe no Núcleo Mestre: gravar um id de
        // ghe_ges que não está em sst_ges violaria a chave estrangeira.
        const payload: Record<string, string> = { ghe_id: gesId };
        if (vinculos.nucleoIds.has(gesId)) payload.ges_id = gesId;
        const { error } = await (supabase.from as any)("pgr_inventario_itens")
          .update(payload).in("id", ids);
        if (!error) { ligados += ids.length; codigos.push(codigoDoGes(gesId) || "?"); }
      }
      if (ligados > 0) {
        toast.success(
          `${ligados === 1 ? "1 item ficou" : `${ligados} itens ficaram`} sem GES e ${ligados === 1 ? "foi vinculado" : "foram vinculados"} ao ${codigos.length === 1 ? `GES ${codigos[0]}` : `GES ${[...new Set(codigos)].join(", ")}`} pela estrutura cadastrada.`,
        );
        qc.invalidateQueries({ queryKey: ["pgr-inventario", pgrId] });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orfaos, editavel, vinculos]);

  /** Os que sobraram: nenhum grupo bate, ou mais de um bate. */
  const semResposta = useMemo(() => orfaos.filter((o) => o.cand.length !== 1), [orfaos]);

  /**
   * O GES do perigo levantado, para o botão "Trazer" já abrir com ele escolhido.
   *
   * O levantamento pode ter sido feito por setor, sem apontar grupo — e era daí
   * que saíam as linhas "N.A" do inventário. Resolver aqui evita criar o
   * problema, em vez de só consertá-lo depois.
   */
  const gesSugeridoPara = (l: Levantado): string => {
    if (l.ges_id) return l.ges_id;
    const nomeSetor = vinculos?.setores.find((s) => s.id === l.setor_id)?.nome || "";
    const cand = candidatosDe({
      setor: nomeSetor,
      funcoes: (l.trabalhadores_expostos || "").split(/\n|,|;/),
    });
    return cand.length === 1 ? cand[0] : "";
  };

  /**
   * O que ainda está mesmo pendente do levantamento preliminar.
   *
   * Antes o aviso listava a tabela inteira e só descontava o que casasse
   * LETRA POR LETRA com a descrição de algum item — ignorando o estado que a
   * própria etapa 5 registra. Dava aviso eterno em três situações legítimas:
   *
   * - perigo `tratado_diretamente`: resolvido na hora, não gera item;
   * - perigo `nao_identificado`: descartado com justificativa, que é o
   *   registro que a NR-01 exige — trazer para o inventário seria errado;
   * - perigo já trazido cuja descrição foi detalhada no item ("Sobrecarga"
   *   virando "Pressão por metas, prazos curtos, sobrecarga"): o texto deixa
   *   de bater e o aviso ressuscita.
   *
   * Agora vale o mesmo critério da etapa 5 — pendente é `avaliacao_aprofundada`
   * sem `inventario_item_id` —, e a comparação por texto fica só como rede para
   * os perigos trazidos antes de o vínculo passar a ser gravado.
   */
  const naoAproveitados = useMemo(() => {
    const norm = (s: string) => (s || "").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    const textos = (itens as { perigo_descricao?: string }[])
      .map((i) => norm(i.perigo_descricao || "")).filter(Boolean);

    /** O perigo aparece em algum item, inteiro ou dentro de uma descrição maior? */
    const jaNoInventario = (bruto: string) => {
      const alvo = norm(bruto);
      if (!alvo) return false;
      // Abaixo de 6 caracteres, "conter" acerta por acaso ("EPI", "gás").
      const podeConter = alvo.length >= 6;
      return textos.some((t) => t === alvo || (podeConter && t.includes(alvo)));
    };

    return levantados.filter((l) =>
      (l.tratamento || "avaliacao_aprofundada") === "avaliacao_aprofundada"
      && !l.inventario_item_id
      && !jaNoInventario(l.perigo_descricao));
  }, [levantados, itens]);

  const ambienteDe = (i: any): string =>
    clean(i.descricao_ambiente) || clean(i.ghe?.descricao_ambiente) || clean(i.ghe?.ambiente) || "";

  /** Texto de uma linha ("A; B" ou em linhas) para o array que a coluna espera. */
  const emLista = (v?: string | null) =>
    (v || "").split(/\n|;/).map((s) => s.trim()).filter(Boolean);

  /**
   * Fecha a pendência do levantamento apontando para o item criado.
   *
   * É esse vínculo que faz o aviso sumir de vez — e é ele que a etapa 5 lê
   * para mostrar "No inventário" em vez de "Pendente". Sem ele, a única defesa
   * era comparar textos, que quebra assim que alguém detalha a descrição.
   *
   * O casamento é por posição: o insert em lote devolve as linhas na ordem em
   * que foram enviadas. Se as contagens não baterem, prefiro não ligar nada a
   * ligar errado — o aviso continua, o que é chato, mas não mente.
   */
  const ligarAoLevantamento = async (idsLevantados: string[], idsCriados: string[]) => {
    if (idsLevantados.length !== idsCriados.length) return;
    await Promise.all(idsLevantados.map((idLev, i) =>
      (supabase.from as any)("pgr_levantamento_preliminar")
        .update({ inventario_item_id: idsCriados[i] }).eq("id", idLev)));
  };

  const trazerTodos = async () => {
    setBusyTrazer(true);
    try {
      const inserts = naoAproveitados.map((l) => {
        // O grupo primeiro: é dele que sai todo o resto do "onde".
        const gesId = gesSugeridoPara(l);
        const ctx = contextoDoGes(gesId);
        // As funções do próprio levantamento têm precedência sobre as do grupo:
        // quem escreveu "só os soldadores" no campo está restringindo de
        // propósito, e sobrescrever isso com o grupo inteiro seria mentir.
        const funcoes = emLista(l.trabalhadores_expostos);
        const expostos = funcoes.length ? funcoes : ctx.funcoes;
        const controles = emLista(l.medidas_existentes);
        return {
          pgr_id: pgrId,
          empresa_id: empresaId,
          grupo: l.grupo || "fisico",
          perigo_descricao: clean(l.perigo_descricao),
          fonte_geradora: clean(l.fonte_circunstancia) || null,
          lesoes: clean(l.possiveis_lesoes) || null,
          // funcoes_snapshot e controles_existentes são text[]; os nomes
          // funcoes_text/controles_text são campos do formulário e não existem
          // na tabela — gravá-los fazia a importação inteira ser recusada.
          funcoes_snapshot: nomesUnicos(expostos).length ? nomesUnicos(expostos) : null,
          controles_existentes: controles.length ? controles : null,
          setor: ctx.setor || null,
          descricao_ambiente: ctx.ambiente || null,
          processo: ctx.processo || null,
          ghe_id: gesId || null,
          ges_id: gesId && vinculos?.nucleoIds.has(gesId) ? gesId : null,
          severidade: 3,
          probabilidade: 3,
          classificacao: null,
          avaliacao_estado: "pendente",
        };
      });

      const { data: criados, error } = await (supabase.from as any)("pgr_inventario_itens")
        .insert(inserts).select("id");
      if (error) throw error;

      await ligarAoLevantamento(naoAproveitados.map((l) => l.id), (criados || []).map((c: any) => c.id));

      const semGrupo = inserts.filter((i) => !i.ghe_id).length;
      toast.success(
        `${inserts.length} ${inserts.length === 1 ? "perigo importado" : "perigos importados"}.`
        + (semGrupo ? ` ${semGrupo} sem GES — escolha o grupo no aviso abaixo.` : ""),
      );
      qc.invalidateQueries({ queryKey: ["pgr-inventario", pgrId] });
      qc.invalidateQueries({ queryKey: ["pgr-levantamento-pendente", pgrId] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusyTrazer(false);
    }
  };

  /**
   * As três chaves de agrupamento visual da tabela, do mais externo ao mais
   * interno. Elas espelham a hierarquia real dos dados: ambiente e processo
   * pertencem ao Setor, o GES pertence ao Setor, e as funções pertencem ao GES.
   *
   * Antes havia só duas, e a de fora era `GES + ambiente` — com o GES dentro
   * dela, dois grupos do MESMO setor viravam blocos separados e o parágrafo do
   * ambiente saía reimpresso por inteiro em cada um.
   */
  /**
   * O texto da coluna Função, numa definição só.
   *
   * Sem repetir nome: o vínculo do grupo traz uma linha por cópia da
   * função no cadastro, e o GES 01 desta base tem "Ajudante de Confecção"
   * e "Analista de PCP" duas vezes. Sem função cadastrada no grupo, vale
   * o que foi gravado no próprio item.
   */
  const textoDasFuncoes = (i: any) => {
    const vivas = nomesUnicos(i.ghe?.funcoes?.map((f: any) => f.nome_funcao));
    if (vivas.length > 0) return vivas.join(", ");
    const doSnapshot = nomesUnicos(i.funcoes_snapshot);
    return doSnapshot.length > 0 ? doSnapshot.join(", ") : NA;
  };

  const chaveSetor = (i: any) =>
    [i.setor || "", ambienteDe(i), i.processo || ""].join("§");
  const chaveGes = (i: any) => [chaveSetor(i), i.ghe?.codigo || ""].join("§");

  /*
   * A coluna GES mescla pelo CÓDIGO, não pelo setor.
   *
   * O GES 01 da G91 atende PCP, FINANCEIRO, RH e SESMT. Com a chave do
   * setor dentro, ele saía escrito quatro vezes, em quatro células
   * seguidas. Na planilha que gerou o PGR é uma célula só cobrindo as
   * quatro linhas — e é assim que o técnico lê o documento.
   *
   * As outras chaves continuam com o setor, de propósito: dois riscos
   * iguais em setores diferentes precisam continuar sendo duas linhas.
   */
  const chaveDaColunaDeGes = (i: any) => i.ghe?.codigo || "";

  /*
   * A função acompanha o GES, mas o texto entra na chave.
   *
   * Quando o grupo não tem função cadastrada, a tela cai no que foi
   * gravado em cada item — e aí o texto muda de setor para setor dentro
   * do mesmo GES. Mesclar só pelo código esconderia as outras listas
   * atrás da primeira, e o SESMT apareceria como "Assistente
   * Financeiro".
   */
  const chaveDaColunaDeFuncao = (i: any) =>
    [chaveDaColunaDeGes(i), textoDasFuncoes(i)].join("§");
  const chaveAgente = (i: any) => [chaveGes(i), i.grupo || ""].join("§");

  /**
   * Chave do risco. Estava escrita três vezes, com a mesma lista de 14 campos
   * copiada — mudar a composição em três cópias é erro na certa.
   */
  const chaveRisco = (i: any) => [
    chaveGes(i),
    i.grupo ?? "",
    i.perigo_descricao ?? "",
    i.fonte_geradora ?? "",
    i.lesoes ?? "",
    i.limite_tolerancia ?? "",
    i.medicao_valor != null
      ? `${i.medicao_valor}${i.medicao_unidade ? " " + i.medicao_unidade : ""}` : NA,
    i.tipo_exposicao ?? "",
    val(i.metodologia_avaliacao ?? i.tecnica_utilizada ?? i.tipo_avaliacao),
    Array.isArray(i.controles_existentes) && i.controles_existentes.length > 0
      ? i.controles_existentes.join("; ") : NA,
    i.epi ?? "",
    val(i.atenuacao ?? i.fator_protecao ?? i.epi_fator_protecao),
    i.probabilidade ?? "",
    i.severidade ?? "",
  ].join("§");

  const filtrados = useMemo(() => {
    const q = busca.toLowerCase();
    const base = !q ? itens : itens.filter((i: any) =>
      i.perigo_descricao?.toLowerCase().includes(q) ||
      i.fonte_geradora?.toLowerCase().includes(q) ||
      i.ghe?.codigo?.toLowerCase().includes(q) ||
      i.ghe?.nome?.toLowerCase().includes(q));
    /*
     * GES 01 primeiro, depois 02 — mas por SETOR, não linha a linha.
     *
     * A tabela mescla Ambiente, Setor e Processo ao longo das linhas de um
     * mesmo setor, e mesclar só funciona em linhas vizinhas. Ordenar direto
     * pelo código do GES separaria as linhas de um setor com mais de um grupo
     * e o parágrafo do ambiente voltaria a ser reimpresso em cada um.
     *
     * A regra está em `ordenarInventario`, com teste para essa parte.
     */
    return ordenarInventario(base as any[], {
      chaveSetor: (i: any) => chaveSetor(i),
      codigoGes: (i: any) => i.ghe?.codigo,
      grupo: (i: any) => i.grupo,
      desempate: (i: any) => `${i.perigo_descricao || ""}§${i.id}`,
    });
  }, [itens, busca]);

  const stats = useMemo(() => {
    const porClasse: Record<PgrClasse, number> = {
      trivial: 0, toleravel: 0, moderado: 0, substancial: 0, intoleravel: 0,
    };
    let naoAvaliado = 0;
    let acao = 0;
    itens.forEach((i: any) => {
      const c = (i.classificacao as PgrClasse | null)
        ?? classificarRisco(i.severidade, i.probabilidade);
      if (c && porClasse[c] != null) porClasse[c]++;
      else naoAvaliado++;
      if (i.necessita_acao) acao++;
    });
    return { total: itens.length, porClasse, naoAvaliado, acao };
  }, [itens]);

  const excluirGrupo = async (ids: string[]) => {
    const { error } = await (supabase.from as any)("pgr_inventario_itens").delete().in("id", ids);
    if (error) toast.error(error.message);
    else {
      toast.success(ids.length > 1 ? `${ids.length} itens excluídos` : "Item excluído");
      qc.invalidateQueries({ queryKey: ["pgr-inventario", pgrId] });
    }
    setDelState(null);
  };

  /**
   * Abre o formulário de item NOVO já no GES (e, se vier, no grupo de agente).
   * O local — setor, ambiente, processo e funções — vem do GES; a pessoa só
   * descreve o agente.
   */
  const novoAgenteNoGes = (gesId: string, grupo?: string) => {
    setEditId(null);
    setEditGroupIds([]);
    setTrazendoDe(null);
    setPreencher(grupo ? { ghe_id: gesId, grupo } : { ghe_id: gesId });
    setDialogOpen(true);
  };

  /** Quais agentes cada GES já tem — e quais ainda não foram olhados. */
  const agentesPorGes = useMemo(
    () => resumoDeAgentesPorGes(vinculos?.ges ?? [], itens as any[]),
    [vinculos, itens],
  );
  const [verAgentes, setVerAgentes] = useState(true);

  const onSaved = () => {
    qc.invalidateQueries({ queryKey: ["pgr-inventario", pgrId] });
    // O item trazido fecha a pendência do levantamento — sem recarregar esta
    // lista, o aviso continuaria na tela cobrando um perigo já resolvido.
    qc.invalidateQueries({ queryKey: ["pgr-levantamento-pendente", pgrId] });
  };

  return (
    <div className="space-y-3">
      {!editavel && (
        <Card className="border-amber-300 bg-amber-50">
          <CardContent className="p-3 text-sm text-amber-800 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            PGR <b>{status}</b> não permite edição direta do inventário. Abra uma revisão para alterar.
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-3 flex flex-wrap gap-2 items-center justify-between">
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">Total: {stats.total}</Badge>
            {CLASSES_ORDENADAS.map((c) => (
              <Badge key={c} className={CLASSE_TEXT[c]} variant="outline">
                {CLASSE_LABEL[c]}: {stats.porClasse[c]}
              </Badge>
            ))}
            {stats.naoAvaliado > 0 && (
              <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300">
                Não avaliado: {stats.naoAvaliado}
              </Badge>
            )}
              <button 
                type="button"
                onClick={() => {
                  const btn = document.querySelector('button[role="tab"][value="acoes"]') as HTMLButtonElement;
                  if (btn) btn.click();
                }}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 transition-colors cursor-pointer"
                title="Clique para ir ao Plano de Ação e cadastrar o que falta"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Requer ação: {stats.acao}
              </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportarOficial}
              disabled={exportando}
              className="gap-1.5"
              title="Exportar inventário de riscos e plano de ação na planilha oficial (3 abas)"
            >
              {exportando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {exportando ? "Gerando..." : "Exportar Excel"}
            </Button>

            {editavel && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setImportarModalOpen(true)}
                className="gap-1.5 border-amber-300 hover:bg-amber-50 text-amber-900"
                title="Importar riscos de planilha Excel (.xlsx, .xlsm, .csv)"
              >
                <Upload className="h-4 w-4 text-amber-700" /> Importar Planilha
              </Button>
            )}

            {editavel && (
              <Button size="sm" onClick={() => { setEditId(null); setPreencher(null); setDialogOpen(true); }}>
                <Plus className="h-4 w-4 mr-1" /> Novo item
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Bloco de perigos não aproveitados foi removido a pedido do usuário */}

      {/* O que o vínculo automático não conseguiu resolver sozinho. Não dá para
          escolher no lugar de quem responde tecnicamente pelo documento: ou
          nenhum grupo bate com o setor/função da linha, ou mais de um bate. */}
      {editavel && semResposta.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="p-3 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-700" />
              <p className="text-sm text-amber-900">
                <b>{semResposta.length}</b> {semResposta.length === 1 ? "item está sem GES" : "itens estão sem GES"}.
                O GES é quem responde pelo risco no documento — sem ele a linha sai <b>N.A</b> no PGR.
              </p>
            </div>
            <ul className="space-y-1">
              {semResposta.map(({ item, cand }) => (
                <li key={item.id} className="flex items-center gap-2 rounded border bg-background px-2 py-1.5">
                  <span className="text-sm min-w-0 flex-1 truncate" title={item.perigo_descricao}>
                    {clean(item.setor) && <b className="mr-1">{item.setor} ·</b>}
                    {item.perigo_descricao}
                  </span>
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    {cand.length === 0
                      ? "nenhum grupo bate com o setor/função"
                      : `${cand.length} grupos possíveis: ${cand.map(codigoDoGes).filter(Boolean).join(", ")}`}
                  </span>
                  <Button size="sm" variant="outline" className="h-7 text-xs shrink-0"
                    onClick={() => { setEditId(item.id); setEditGroupIds([item.id]); setDialogOpen(true); }}>
                    Escolher GES
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Agentes por GES: o que cada grupo já tem e onde adicionar o próximo.
          A tabela abaixo é a planilha do documento — boa para conferir, ruim
          para enxergar que o GES-03 ainda não tem nenhum agente químico. */}
      {agentesPorGes.length > 0 && (
        <Card>
          <CardContent className="p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Agentes por GES</h3>
                <p className="text-xs text-muted-foreground">
                  Colorido = já tem item cadastrado. Cinza = ainda nenhum.
                  {editavel && " Clique num agente para adicionar outro desse tipo ao GES."}
                </p>
              </div>
              <Button size="sm" variant="ghost" className="h-8 text-xs"
                aria-expanded={verAgentes} onClick={() => setVerAgentes((v) => !v)}>
                {verAgentes ? "Ocultar" : `Mostrar (${agentesPorGes.length} GES)`}
              </Button>
            </div>
            {verAgentes && (
              <ul className="divide-y rounded border" aria-label="Agentes por GES">
                {agentesPorGes.map((g) => (
                  <li key={g.id} className="flex flex-col gap-2 p-2 sm:flex-row sm:items-center">
                    <div className="min-w-0 sm:w-56 sm:shrink-0">
                      <p className="text-sm font-semibold break-words">
                        {g.codigo}{g.nome ? ` · ${g.nome}` : ""}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {g.itens === 0 ? "Nenhum item no inventário" : `${g.itens} ${g.itens === 1 ? "item" : "itens"}`}
                        {g.outros > 0 && ` (${g.outros} de outros grupos)`}
                      </p>
                    </div>
                    <div className="flex flex-1 flex-wrap gap-1.5">
                      {g.agentes.map((a) => {
                        const cor = corDoGrupo(a.grupo);
                        const tem = a.itens > 0;
                        const rotulo = `${a.rotulo}: ${tem ? `${a.itens} ${a.itens === 1 ? "item" : "itens"}` : "nenhum"}`;
                        const estilo: CSSProperties = tem
                          ? { backgroundColor: cor.fundo, color: cor.texto, borderColor: cor.fundo }
                          : {};
                        const classe = `inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium ${
                          tem ? "" : "border-dashed border-slate-300 bg-slate-50 text-slate-500"}`;
                        return editavel ? (
                          <button key={a.grupo} type="button" style={estilo} className={`${classe} hover:opacity-90`}
                            aria-label={`${rotulo}. Adicionar agente ${a.rotulo} ao ${g.codigo}`}
                            title={`Adicionar agente ${a.rotulo} ao ${g.codigo}`}
                            onClick={() => novoAgenteNoGes(g.id, a.grupo)}>
                            {a.rotulo}{tem && <span className="font-bold">{a.itens}</span>}
                          </button>
                        ) : (
                          <span key={a.grupo} style={estilo} className={classe} aria-label={rotulo}>
                            {a.rotulo}{tem && <span className="font-bold">{a.itens}</span>}
                          </span>
                        );
                      })}
                    </div>
                    {editavel && (
                      <Button size="sm" variant="outline" className="h-8 shrink-0 self-start sm:self-auto"
                        aria-label={`Adicionar agente ao ${g.codigo}`}
                        onClick={() => novoAgenteNoGes(g.id)}>
                        <Plus className="h-3.5 w-3.5 mr-1" /> Agente
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-3">
          <div className="flex items-center gap-2 mb-3">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input placeholder="Buscar por perigo, GES, fonte..." value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          {isLoading ? (
            <p className="text-center py-6 text-muted-foreground text-sm">Carregando…</p>
          ) : filtrados.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-sm text-muted-foreground">Nenhum item no inventário ainda.</p>
              {editavel && <p className="text-xs text-muted-foreground mt-1">Clique em “Novo item”: escolhido o GES, ambiente, setor, processo e funções vêm junto.</p>}
            </div>
          ) : (
            <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-190px)] min-h-[360px] -mx-3 px-3">
              {/*
                A área da tabela ocupava 100vh − 320 px. Num notebook de 720 px
                de altura isso dava 400 px — e, com o cabeçalho preso no topo,
                sobravam ~200 px para os riscos. A conta agora desconta só o
                que fica de fato em volta (barra do sistema e botões de
                Voltar/Continuar), com um piso para telas muito baixas.
              */}
              {/*
                Sem a borda de cima nos títulos: com bordas coladas
                (border-collapse), o Chrome não leva essa borda junto quando
                o cabeçalho fica preso no topo. Sobrava 1 px transparente, e
                o texto das linhas passava por ali como um fiapo picotado em
                cima do cabeçalho.
              */}
              <table className="w-full text-[11px] border-collapse [&_thead_th]:border-t-0">
                {/*
                  z-50 aqui, e não z-30, por causa de uma armadilha de
                  empilhamento: `z-30` no <thead> CRIA um contexto próprio, e
                  dentro dele o `z-50` dos <th> só vale entre irmãos. Contra o
                  resto da tabela o cabeçalho inteiro valia 30 — abaixo das
                  células congeladas do corpo, que são z-40.

                  O efeito: ao rolar a tabela para baixo, o texto do ambiente,
                  o setor e o GES passavam POR CIMA do cabeçalho, que sumia nas
                  três primeiras colunas.
                */}
                <thead className="bg-amber-200 sticky top-0 z-50">
                  <tr className="text-amber-950">
                    {/* As três primeiras ficam congeladas à esquerda: são o
                        contexto da linha, e sem elas rolar até a classificação
                        obrigava a voltar para saber de qual setor/GES era. As
                        larguras aqui são fixas porque o `left` das seguintes é
                        a soma delas. */}
                    <th className={`${CTX_TH} w-[200px] min-w-[200px] max-w-[200px] left-0`}>Descrição do ambiente</th>
                    <th className={`${CTX_TH} w-[130px] min-w-[130px] max-w-[130px] left-[200px]`}>Setor</th>
                    <th className={`${CTX_TH} w-[56px] min-w-[56px] max-w-[56px] px-1 left-[330px] text-center shadow-[6px_0_6px_-6px_rgba(0,0,0,0.25)]`}>
                      <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE}`}>GES</div>
                    </th>
                    <th className="p-1.5 text-center border border-amber-400 w-[180px] min-w-[180px]">Função</th>
                    <th className="p-1.5 text-center border border-amber-400 w-[400px] min-w-[400px]">Processo</th>
                    <th className="p-1.5 text-center border border-amber-400 w-[90px] min-w-[90px]">Agente</th>
                    <th className="p-1.5 text-center border border-amber-400 w-[200px] min-w-[200px]">Tipo de<br/>agente</th>
                    <th className="p-1.5 text-center border border-amber-400 w-[250px] min-w-[250px]">Fonte de<br/>exposição</th>
                    <th className="p-1.5 text-center border border-amber-400 w-[250px] min-w-[250px]">Possíveis lesões ou<br/>agravos à saúde</th>
                    {detalhes && (
                      <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[32px]">
                        <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>Limite de exposição</div>
                      </th>
                    )}
                    {detalhes && (
                      <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[32px]">
                        <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>Intensidade / concentração</div>
                      </th>
                    )}
                    <th className="p-1.5 text-center border border-amber-400 w-[70px]">Tipo / tempo<br/>de exposição</th>
                    {detalhes && (
                      <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[32px]">
                        <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>Técnica utilizada</div>
                      </th>
                    )}
                    <th className="p-1.5 text-center border border-amber-400 w-[130px]">Proc. administrativo / EPC /<br/>organização do trabalho</th>
                    <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[24px]">
                      <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>EPI</div>
                    </th>
                    {detalhes && (
                      <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[32px]">
                        <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>Atenuação / fator de proteção</div>
                      </th>
                    )}
                    <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[24px]">
                      <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>Prob.</div>
                    </th>
                    <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[24px]">
                      <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>Sev.</div>
                    </th>
                    <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[24px]">
                      <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>Total</div>
                    </th>
                    <th className="px-1 py-1.5 align-bottom border border-amber-400 w-[32px]">
                      <div style={ROTULO_GIRADO} className={`${ROTULO_GIRADO_CLASSE} text-amber-950 font-bold`}>Classificação do risco</div>
                    </th>
                    {/* Ações não precisa de texto para economizar espaço */}
                    <th className="p-1 border border-amber-400 bg-amber-200"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtrados.map((i: any, idx: number) => {
                    const ambiente = ambienteDe(i);
                    const gesCod = i.ghe?.codigo || "";

                    /*
                     * Mesclar é juntar linhas vizinhas que mostram a mesma
                     * coisa. A regra está em src/lib/inventarioOrdem.ts, com
                     * teste — antes vivia aqui dentro, sem teste nenhum.
                     */
                    const alcance = (chaveDe: (x: any) => string) =>
                      alcanceDoBloco(filtrados, idx, chaveDe);
                    const primeiroDe = (chaveDe: (x: any) => string) =>
                      abreBloco(filtrados, idx, chaveDe);

                    // Ambiente, Setor e Processo saem uma vez por SETOR; GES e
                    // Função, uma vez por GES; o resto, uma vez por risco.
                    const abreSetor = primeiroDe(chaveSetor);
                    const linhasDoSetor = abreSetor ? alcance(chaveSetor) : 1;
                    // O ambiente mescla pelo TEXTO: setores seguidos com a mesma
                    // descrição mostram o parágrafo uma vez só (como no PDF).
                    const chaveAmbiente = (x: any) => ambienteDe(x) || NA;
                    const abreAmbiente = primeiroDe(chaveAmbiente);
                    const linhasDoAmbiente = abreAmbiente ? alcance(chaveAmbiente) : 1;
                    const abreGes = abreBloco(filtrados, idx, chaveDaColunaDeGes);
                    const linhasDoGes = abreGes ? alcanceDoBloco(filtrados, idx, chaveDaColunaDeGes) : 1;
                    const abreFuncao = abreBloco(filtrados, idx, chaveDaColunaDeFuncao);
                    const linhasDaFuncao = abreFuncao ? alcanceDoBloco(filtrados, idx, chaveDaColunaDeFuncao) : 1;
                    const abreAgente = primeiroDe(chaveAgente);
                    const linhasDoAgente = abreAgente ? alcance(chaveAgente) : 1;
                    const isFirstOfRisk = primeiroDe(chaveRisco);
                    const riskRowSpan = isFirstOfRisk ? alcance(chaveRisco) : 1;

                    // O valor gravado pelo trigger tem precedência; o cálculo local
                    // é apenas fallback para itens ainda não persistidos.
                    const clsPgr = (i.classificacao as PgrClasse | null)
                      ?? classificarRisco(i.severidade, i.probabilidade);
                    const total = i.nivel_risco ?? i.severidade * i.probabilidade;
                    const controles = Array.isArray(i.controles_existentes) && i.controles_existentes.length > 0
                      ? i.controles_existentes.join("; ") : NA;
                    const funcoes = textoDasFuncoes(i);
                    const intensidade = i.medicao_valor != null
                      ? `${i.medicao_valor}${i.medicao_unidade ? " " + i.medicao_unidade : ""}` : NA;
                    const tecnica = val(i.metodologia_avaliacao ?? i.tecnica_utilizada ?? i.tipo_avaliacao);
                    const atenuacao = val(i.atenuacao ?? i.fator_protecao ?? i.epi_fator_protecao);

                    // Os itens cobertos por esta linha de risco — é o que os
                    // botões de editar/excluir em grupo operam.
                    const cobertos = filtrados.slice(idx, idx + riskRowSpan);
                    const groupIds: string[] = cobertos.map((x: any) => x.id);
                    const groupSetores: string[] = cobertos.map((x: any) => x.setor || NA);

                    return (
                      <tr key={i.id} className={`hover:bg-muted/40 align-middle ${abreSetor ? "border-t-2 border-t-amber-400" : "border-t border-t-amber-100"}`}>
                        {/* Ambiente, Setor e Processo pertencem ao setor: saem uma
                            vez por setor, por mais GES que ele tenha. Antes o GES
                            entrava na chave e o parágrafo do ambiente era
                            reimpresso inteiro em cada grupo. */}
                        {abreAmbiente && (
                          <td rowSpan={linhasDoAmbiente} data-ambiente style={{ backgroundColor: "#fffbeb" }} className={`p-1.5 pt-2 border border-amber-300 align-middle font-medium leading-snug sticky left-0 z-40 w-[200px] min-w-[200px] max-w-[200px] break-words`}>
                            <ExpandableText text={ambiente || NA} />
                          </td>
                        )}
                        {abreSetor && (
                          <td rowSpan={linhasDoSetor} style={{ backgroundColor: "#ffffff" }} className="p-1.5 pt-2 border align-middle sticky left-[200px] z-40 w-[130px] min-w-[130px] max-w-[130px] font-medium leading-snug break-words">{val(i.setor)}</td>
                        )}
                        {abreGes && (
                          <td rowSpan={linhasDoGes} style={{ backgroundColor: "#fffbeb" }} className={`px-1 py-1.5 pt-2 border border-amber-300 align-middle text-center font-bold text-sm sticky left-[330px] z-40 shadow-[6px_0_6px_-6px_rgba(0,0,0,0.25)] w-[56px] min-w-[56px] max-w-[56px]`}>
                            {/* Sem grupo a linha sai N.A no PGR emitido. Marcar
                                em âmbar é o que faz a falha aparecer antes da
                                emissão, e não depois. */}
                            {/* Só o número, numa linha: o cabeçalho já diz GES.
                                Com o código inteiro e quebra livre, "GES-01"
                                saía partido em "GES" / "-01". */}
                            {gesCod
                              ? <span className="whitespace-nowrap" data-codigo-ges title={gesCod}>{numeroDoGes(gesCod)}</span>
                              : <span className="text-amber-700" title="Item sem GES — sai N.A no documento emitido">{NA}</span>}
                            {/* Mais um agente neste GES, sem escolher o grupo de novo. */}
                            {editavel && gesCod && i.ghe_id && (
                              <button type="button"
                                onClick={() => novoAgenteNoGes(i.ghe_id)}
                                aria-label={`Adicionar agente ao ${gesCod}`}
                                title={`Adicionar agente ao ${gesCod}`}
                                className="mx-auto mt-1 flex h-7 w-7 items-center justify-center rounded border border-amber-400 bg-white text-amber-800 hover:bg-amber-100">
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                        {/* As funções vêm do GES — uma vez por grupo. */}
                        {abreFuncao && (
                          <td rowSpan={linhasDaFuncao} className="p-1.5 pt-2 border align-middle">
                            <ExpandableText text={funcoes} />
                          </td>
                        )}
                        {abreSetor && (
                          <td rowSpan={linhasDoSetor} className="p-1.5 pt-2 border align-middle">
                            <ExpandableText text={val(i.processo)} />
                          </td>
                        )}
                        {/* Cor do mapa de riscos: verde físico, vermelho
                            químico, marrom biológico, amarelo ergonômico, azul
                            acidente. Numa tabela de dezoito colunas, a cor diz
                            o grupo antes de a palavra ser lida. */}
                        {abreAgente && (
                          <td rowSpan={linhasDoAgente}
                            className="p-1.5 pt-2 border align-middle text-center font-semibold"
                            style={{
                              backgroundColor: corDoGrupo(i.grupo).fundo,
                              color: corDoGrupo(i.grupo).texto,
                            }}>
                            {GRUPO_LABEL[i.grupo] || NA}
                          </td>
                        )}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border align-middle bg-amber-50/30">
                          <ExpandableText text={val(i.tipo_agente)} />
                        </td>}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border align-middle bg-amber-50/30">
                          <ExpandableText text={val(i.perigo_descricao) || val(i.fonte_geradora)} />
                        </td>}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border align-middle bg-amber-50/30">
                          <ExpandableText text={val(i.lesoes)} />
                        </td>}
                        {detalhes && isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">{val(i.limite_tolerancia)}</td>}
                        {detalhes && isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">{intensidade}</td>}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">{val(exposicaoDoInventario(i))}</td>}
                        {detalhes && isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">{tecnica}</td>}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">
                          <ExpandableText text={controles} />
                        </td>}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">{val(i.epi)}</td>}
                        {detalhes && isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">{atenuacao}</td>}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">{i.probabilidade}</td>}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle bg-amber-50/30">{i.severidade}</td>}
                        {isFirstOfRisk && <td rowSpan={riskRowSpan} className="p-1.5 pt-2 border text-center align-middle font-semibold bg-amber-50/30">{total}</td>}
                        {/* Célula pintada com a cor da classe, como a coluna
                            Agente. Era uma etiqueta pequena de fundo claro no
                            meio de uma célula clara: a linha crítica não
                            saltava numa tabela de dezoito colunas. */}
                        {isFirstOfRisk && (
                          <td rowSpan={riskRowSpan}
                            className="p-1.5 border align-middle text-center font-semibold"
                            style={{
                              backgroundColor: corDaClasse(clsPgr).fundo,
                              color: corDaClasse(clsPgr).texto,
                            }}>
                            {classeLabel(clsPgr)}
                          </td>
                        )}

                        {isFirstOfRisk && (
                          <td rowSpan={riskRowSpan} className="p-1 border text-center align-middle bg-white">
                            {editavel && (
                              <div className="flex flex-col items-center gap-1 justify-center">
                                <Button size="icon" variant="ghost" title={groupIds.length > 1 ? `Editar grupo (${groupIds.length} setores)` : "Editar item"} onClick={() => { setEditId(i.id); setEditGroupIds(groupIds); setDialogOpen(true); }}>
                                  <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                                </Button>
                                <Button size="icon" variant="ghost" className="hover:bg-destructive/10 hover:text-destructive" title={groupIds.length > 1 ? `Excluir grupo (${groupIds.length} setores)` : "Excluir item"} onClick={() => setDelState({ ids: groupIds, setores: groupSetores })}>
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="text-[10px] text-muted-foreground mt-2">
                Classificação PGR — Trivial (1-3) · Tolerável (4-8) · Moderado (9-12) · Substancial (13-15) · Intolerável (16-25).
                Campos sem dado exibem <b>N.A</b>. O documento emitido (PDF/Excel) continua saindo com todas as colunas.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <InventarioItemDialog
        open={dialogOpen}
        onOpenChange={(o) => { setDialogOpen(o); if (!o) { setEditGroupIds([]); setTrazendoDe(null); } }}
        pgrId={pgrId} empresaId={empresaId} itemId={editId} valoresIniciais={preencher}
        groupItemIds={editGroupIds} levantamentoId={trazendoDe}
        itensExistentes={itens as any[]}
        onSaved={onSaved}
      />

      <ImportarInventarioDialog
        open={importarModalOpen}
        onOpenChange={setImportarModalOpen}
        pgrId={pgrId}
        empresaId={empresaId}
        onImported={onSaved}
      />

      <AlertDialog open={!!delState} onOpenChange={(o) => { if (!o) setDelState(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir risco do inventário?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Isso removerá o risco dos setores vinculados neste grupo, mas <b>não apagará</b> o GES, os setores ou as funções cadastradas.</p>
                {delState && (
                  <div className="border rounded p-2 bg-muted/40 text-xs">
                    <div><b>Setores afetados ({delState.ids.length}):</b></div>
                    <div className="mt-1">{delState.setores.join(", ")}</div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => delState && excluirGrupo(delState.ids)} className="bg-red-600 hover:bg-red-700">
              Excluir do inventário
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
