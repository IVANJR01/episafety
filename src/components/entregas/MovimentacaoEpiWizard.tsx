/**
 * Passo a passo de movimentação de EPI, no modelo de campo:
 * trabalhador → tipo (Entrega, Substituição, Perda, Dano) → EPI → dados →
 * conferência → assinatura → registrar.
 *
 * Nada é gravado antes da assinatura. A gravação é UMA chamada à função do
 * banco `registrar_movimentacao_epi`, que confere estoque, grava a
 * movimentação já assinada e atualiza a entrega anterior, tudo ou nada.
 * As regras (o que falta em cada passo, os rótulos de cada tipo) ficam em
 * src/lib/movimentacaoEpi.ts, com teste.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, PackagePlus, RefreshCw, Search, ShieldAlert, Wrench, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SignatureCanvas, { type SignatureCanvasRef } from "@/components/SignatureCanvas";
import { supabase } from "@/integrations/supabase/client";
import { situacaoDoCa } from "@/lib/validadeDoCa";
import {
  PASSOS, TITULO_DO_PASSO, TIPOS_DE_MOVIMENTACAO, argumentosDoRegistro, disponivelDaEntrega, efeitoNoEstoque,
  epiDoEstoqueDaEmpresa, episEmPosse, hojeLocal, impedimentoDoPasso, mensagemDoErro, precisaDeEntregaAnterior,
  problemaDaAssinatura, rotuloDoTipo, rotulosDosCampos, saiDoEstoque, somarBaixas,
  type BaixasPorEntrega, type EntregaEmPosse, type EpiEscolhido, type Passo, type Rascunho, type TipoDeMovimentacao,
} from "@/lib/movimentacaoEpi";

export interface FuncionarioDoWizard {
  id: string;
  nome: string;
  matricula?: string | null;
  cpf?: string | null;
  cargo?: string | null;
  setor?: string | null;
  empresa_id?: string | null;
}

export interface EpiDoWizard {
  id: string;
  nome: string;
  ca?: string | null;
  validade?: string | null;
  descricao?: string | null;
  fabricante?: string | null;
  tamanho?: string | null;
  estoque?: number | null;
  empresa_id?: string | null;
  /** Quando o EPI da tela é cópia de um EPI de contrato, o original. */
  source_epi_id?: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  funcionarios: FuncionarioDoWizard[];
  /** EPIs que podem sair (os do contrato, quando o usuário é de contrato). */
  epis: EpiDoWizard[];
  /** Todos os EPIs, para achar o nome do EPI de uma entrega antiga. */
  catalogo: EpiDoWizard[];
  entregas: EntregaEmPosse[];
  empresaId: string | null;
  unidadeOrigemId?: string | null;
  nomeDaEmpresa: (empresaId?: string | null) => string;
  onRegistrado: () => void;
  /** Abre a devolução (fluxo antigo), quando o usuário pode devolver. */
  onDevolucao?: (funcionarioId: string) => void;
}

const ICONE_DO_TIPO: Record<TipoDeMovimentacao, typeof PackagePlus> = {
  entrega: PackagePlus,
  substituicao: RefreshCw,
  perda: ShieldAlert,
  dano: Wrench,
};

const fmtData = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");
const nomeDoEpi = (e: Pick<EpiDoWizard, "nome" | "tamanho">) => `${e.nome}${e.tamanho ? ` (${e.tamanho})` : ""}`;
const normalizar = (s?: string | null) =>
  (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function rascunhoVazio(): Rascunho {
  return { funcionarioId: "", tipo: null, epi: null, anterior: null, quantidade: "1", data: hojeLocal(), motivo: "" };
}

export default function MovimentacaoEpiWizard(props: Props) {
  const { open, onOpenChange, funcionarios, epis, catalogo, entregas, empresaId } = props;
  const [passo, setPasso] = useState<Passo>("trabalhador");
  const [r, setR] = useState<Rascunho>(rascunhoVazio);
  const [buscaFunc, setBuscaFunc] = useState("");
  const [buscaEpi, setBuscaEpi] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [registradoId, setRegistradoId] = useState<string | null>(null);
  const [responsavel, setResponsavel] = useState<string>("");
  const [sigKey, setSigKey] = useState(0);
  const sigRef = useRef<SignatureCanvasRef>(null);
  const [baixas, setBaixas] = useState<BaixasPorEntrega>({});
  /*
   * Uma chave por movimentação, criada ao abrir. É ela que impede gravar duas
   * vezes: toque duplo em "Confirmar" ou reenvio depois de a internet cair
   * mandam a mesma chave, e o banco devolve o registro que já existe.
   */
  const chave = useRef<string>("");

  useEffect(() => {
    if (!open) return;
    chave.current = crypto.randomUUID();
    setPasso("trabalhador");
    setR(rascunhoVazio());
    setBuscaFunc("");
    setBuscaEpi("");
    setAviso(null);
    setRegistradoId(null);
    setSigKey((k) => k + 1);
    let vivo = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return;
      const { data } = await (supabase.from as any)("profiles").select("nome").eq("user_id", uid).maybeSingle();
      if (vivo) setResponsavel(data?.nome || auth.user?.email || "");
    })();
    return () => { vivo = false; };
  }, [open]);

  const mudar = (parcial: Partial<Rascunho>) => { setAviso(null); setR((prev) => ({ ...prev, ...parcial })); };

  const funcionario = useMemo(() => funcionarios.find((f) => f.id === r.funcionarioId) || null, [funcionarios, r.funcionarioId]);
  const epiPorId = useMemo(() => {
    const m = new Map<string, EpiDoWizard>();
    for (const e of catalogo) m.set(e.id, e);
    for (const e of epis) m.set(e.source_epi_id || e.id, { ...m.get(e.source_epi_id || e.id), ...e });
    return m;
  }, [catalogo, epis]);
  /*
   * Quanto de cada entrega do trabalhador já saiu por substituição, perda ou
   * dano. Uma entrega de 2 com 1 perdida continua ativa, mas só 1 está com
   * ele. Se a consulta falhar, a tela usa a quantidade inteira e o banco
   * confere de novo na hora de gravar.
   */
  useEffect(() => {
    setBaixas({});
    if (!open || !r.funcionarioId) return;
    let vivo = true;
    void (async () => {
      try {
        const { data, error } = await (supabase.from as any)("entregas")
          .select("entrega_origem_id, quantidade, tipo")
          .eq("funcionario_id", r.funcionarioId)
          .not("entrega_origem_id", "is", null);
        if (vivo && !error && Array.isArray(data)) setBaixas(somarBaixas(data));
      } catch { /* sem a informação, vale a quantidade inteira */ }
    })();
    return () => { vivo = false; };
  }, [open, r.funcionarioId]);
  const emPosse = useMemo(() => (r.funcionarioId ? episEmPosse(entregas, r.funcionarioId, baixas) : []), [entregas, r.funcionarioId, baixas]);
  // Só EPIs do estoque da empresa ativa (ou do contrato) podem sair.
  const episDaEmpresa = useMemo(() => epis.filter((e) => epiDoEstoqueDaEmpresa(e, empresaId)), [epis, empresaId]);

  const funcsFiltrados = useMemo(() => {
    const t = normalizar(buscaFunc);
    if (!t) return [];
    const digitos = t.replace(/\D/g, "");
    return funcionarios
      .filter((f) =>
        normalizar(f.nome).includes(t) ||
        normalizar(f.matricula).includes(t) ||
        (digitos.length >= 3 && (f.cpf || "").replace(/\D/g, "").includes(digitos)))
      .slice(0, 30);
  }, [buscaFunc, funcionarios]);

  const episFiltrados = useMemo(() => {
    const t = normalizar(buscaEpi);
    if (!t) return episDaEmpresa.slice(0, 30);
    return episDaEmpresa
      .filter((e) =>
        normalizar(e.nome).includes(t) || normalizar(e.ca).includes(t) ||
        normalizar(e.descricao).includes(t) || normalizar(e.fabricante).includes(t))
      .slice(0, 30);
  }, [buscaEpi, episDaEmpresa]);

  const indice = PASSOS.indexOf(passo);
  const avancar = () => {
    const impedimento = impedimentoDoPasso(passo, r);
    if (impedimento) { setAviso(impedimento); return; }
    setAviso(null);
    setPasso(PASSOS[Math.min(indice + 1, PASSOS.length - 1)]);
  };
  const voltar = () => { setAviso(null); if (indice > 0) setPasso(PASSOS[indice - 1]); };

  const escolherEpi = (e: EpiDoWizard) => {
    const escolhido: EpiEscolhido = { id: e.source_epi_id || e.id, nome: nomeDoEpi(e), ca: e.ca, validade: e.validade, estoque: e.estoque ?? null, empresa_id: e.empresa_id ?? null };
    mudar({ epi: escolhido });
    setBuscaEpi("");
  };

  const confirmar = async () => {
    if (salvando || registradoId) return;
    const assinatura = sigRef.current?.getDataURL() || null;
    const problema = problemaDaAssinatura(assinatura);
    if (problema || !assinatura) { setAviso(problema || "Peça ao trabalhador para assinar antes de confirmar."); return; }
    if (!empresaId) { setAviso("Empresa não identificada. Saia e entre novamente."); return; }
    const pendente = PASSOS.slice(0, -1).find((p) => impedimentoDoPasso(p, r));
    if (pendente) { setPasso(pendente); setAviso(impedimentoDoPasso(pendente, r)); return; }
    setSalvando(true);
    setAviso(null);
    try {
      const args = argumentosDoRegistro({
        rascunho: r, chave: chave.current, empresaId, unidadeOrigemId: props.unidadeOrigemId,
        assinatura, nomeAssinatura: funcionario?.nome || "",
      });
      const { data, error } = await (supabase.rpc as any)("registrar_movimentacao_epi", args);
      if (error) { setAviso(mensagemDoErro(error)); return; }
      setRegistradoId(String(data));
      props.onRegistrado();
    } catch (e: any) {
      setAviso(e?.message || "Não foi possível registrar a movimentação.");
    } finally {
      setSalvando(false);
    }
  };

  const tipo = r.tipo;
  const rotulos = tipo ? rotulosDosCampos(tipo) : null;
  const epiDaOperacao: EpiDoWizard | null = tipo && !saiDoEstoque(tipo)
    ? (r.anterior ? epiPorId.get(r.anterior.epi_id) || null : null)
    : (r.epi ? epiPorId.get(r.epi.id) || { id: r.epi.id, nome: r.epi.nome, ca: r.epi.ca, validade: r.epi.validade } : null);

  /* ---------- pedaços de tela ---------- */

  const CartaoFuncionario = () => funcionario && (
    <div className="rounded-lg border bg-muted/30 p-3 text-sm" data-testid="cartao-funcionario">
      <p className="font-semibold leading-snug">{funcionario.matricula ? `${funcionario.matricula} - ` : ""}{funcionario.nome}</p>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-muted-foreground">Empresa</dt><dd>{props.nomeDaEmpresa(funcionario.empresa_id) || "—"}</dd>
        <dt className="text-muted-foreground">Cargo</dt><dd>{funcionario.cargo || "—"}</dd>
        <dt className="text-muted-foreground">Setor</dt><dd>{funcionario.setor || "—"}</dd>
      </dl>
    </div>
  );

  const CartaoEpi = ({ epi, titulo }: { epi: EpiDoWizard | null; titulo: string }) => {
    if (!epi) return null;
    const ca = situacaoDoCa(epi.validade);
    return (
      <div className="rounded-lg border bg-muted/30 p-3 text-sm">
        <p className="text-[11px] uppercase text-muted-foreground">{titulo}</p>
        <p className="font-semibold leading-snug">{nomeDoEpi(epi)}</p>
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {epi.descricao ? <><dt className="text-muted-foreground">Descrição</dt><dd className="line-clamp-3">{epi.descricao}</dd></> : null}
          <dt className="text-muted-foreground">CA</dt><dd className="font-mono">{epi.ca || "—"}</dd>
          {epi.validade ? <><dt className="text-muted-foreground">Validade do CA</dt>
            <dd className={`font-mono ${ca.nivel === "vencido" ? "text-destructive font-semibold" : ca.nivel === "vence_em_breve" ? "text-amber-600" : ""}`}>
              {fmtData(epi.validade)}{ca.nivel === "vencido" ? " (vencido)" : ""}</dd></> : null}
          {epi.fabricante ? <><dt className="text-muted-foreground">Fabricante</dt><dd>{epi.fabricante}</dd></> : null}
          {typeof epi.estoque === "number" && saiDoEstoque(tipo || "entrega") && titulo !== "EPI anterior" ? <><dt className="text-muted-foreground">Estoque</dt><dd className="tabular-nums">{epi.estoque}</dd></> : null}
        </dl>
      </div>
    );
  };

  const ListaEmPosse = () => (
    emPosse.length === 0 ? (
      <p className="text-sm text-muted-foreground rounded-lg border border-dashed p-3">
        Este trabalhador não tem EPI entregue e ativo no sistema.
      </p>
    ) : (
      <div className="rounded-lg border divide-y max-h-64 overflow-y-auto" role="listbox" aria-label="EPIs com o trabalhador">
        {emPosse.map((e) => {
          const epi = epiPorId.get(e.epi_id);
          const escolhido = r.anterior?.id === e.id;
          return (
            <button key={e.id} type="button" role="option" aria-selected={escolhido}
              onClick={() => mudar({ anterior: e, quantidade: String(Math.min(Number(r.quantidade) || 1, disponivelDaEntrega(e))) })}
              className={`w-full text-left px-3 py-2.5 min-h-[48px] transition-colors ${escolhido ? "bg-primary/10" : "hover:bg-accent"}`}>
              <span className="flex items-center gap-2 text-sm font-medium">
                {escolhido && <Check className="w-4 h-4 text-primary shrink-0" />}
                {epi ? nomeDoEpi(epi) : "EPI não localizado"}
              </span>
              <span className="block text-xs text-muted-foreground">
                {epi?.ca ? `CA ${epi.ca} · ` : ""}
                {disponivelDaEntrega(e) < e.quantidade ? `${disponivelDaEntrega(e)} de ${e.quantidade} un. com ele` : `${e.quantidade} un.`} · entregue em {fmtData(e.data)}
              </span>
            </button>
          );
        })}
      </div>
    )
  );

  const BuscaEpi = () => (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input autoFocus value={buscaEpi} onChange={(e) => setBuscaEpi(e.target.value)} className="pl-9 min-h-[44px]"
          placeholder="Nome, CA ou fabricante do EPI" aria-label="Pesquisar EPI" />
      </div>
      <div className="rounded-lg border divide-y max-h-64 overflow-y-auto" role="listbox" aria-label="EPIs do estoque">
        {episFiltrados.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">Nenhum EPI encontrado no estoque.</p>
        ) : episFiltrados.map((e) => {
          const ca = situacaoDoCa(e.validade);
          const escolhido = r.epi?.id === (e.source_epi_id || e.id);
          return (
            <button key={e.id} type="button" role="option" aria-selected={escolhido} onClick={() => escolherEpi(e)}
              className={`w-full text-left px-3 py-2.5 min-h-[48px] grid grid-cols-[1fr_auto] gap-x-2 transition-colors ${escolhido ? "bg-primary/10" : "hover:bg-accent"}`}>
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-sm font-semibold leading-snug">
                  {escolhido && <Check className="w-4 h-4 text-primary shrink-0" />}{nomeDoEpi(e)}
                </span>
                <span className="block text-[11px] text-muted-foreground">CA {e.ca || "—"} · Estoque: {e.estoque ?? "—"}</span>
              </span>
              {e.validade && (
                <span className={`text-[11px] font-mono tabular-nums ${ca.nivel === "vencido" ? "text-destructive font-semibold" : ca.nivel === "vence_em_breve" ? "text-amber-600" : "text-muted-foreground"}`} title="Validade do CA">
                  {fmtData(e.validade)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  const linhasDaConferencia = (): [string, string][] => {
    if (!tipo) return [];
    const linhas: [string, string][] = [
      ["Funcionário", funcionario?.nome || "—"],
      ["Movimentação", rotuloDoTipo(tipo)],
    ];
    if (tipo === "substituicao") {
      const ant = r.anterior ? epiPorId.get(r.anterior.epi_id) : null;
      linhas.push(["EPI anterior", ant ? `${nomeDoEpi(ant)}${ant.ca ? ` · CA ${ant.ca}` : ""}` : "—"]);
      linhas.push(["Novo EPI", r.epi ? `${r.epi.nome}${r.epi.ca ? ` · CA ${r.epi.ca}` : ""}` : "—"]);
    } else {
      linhas.push(["EPI", epiDaOperacao ? nomeDoEpi(epiDaOperacao) : "—"]);
      linhas.push(["CA", epiDaOperacao?.ca || "—"]);
    }
    linhas.push(["Quantidade", r.quantidade]);
    linhas.push([rotulos!.data, fmtData(r.data)]);
    if (rotulos?.motivo) linhas.push([rotulos.motivo, r.motivo.trim()]);
    linhas.push([tipo === "entrega" ? "Responsável pela entrega" : "Responsável pelo lançamento", responsavel || "Usuário conectado"]);
    return linhas;
  };

  /* ---------- passos ---------- */

  let corpo: JSX.Element | null = null;
  if (registradoId) {
    corpo = (
      <div className="flex flex-col items-center text-center gap-3 py-6" data-testid="registrado">
        <CheckCircle2 className="w-14 h-14 text-green-600" />
        <p className="text-lg font-semibold">{tipo ? rotuloDoTipo(tipo) : "Movimentação"} registrada</p>
        <p className="text-sm text-muted-foreground max-w-xs">
          Ficou na ficha de {funcionario?.nome}, com a assinatura, a data e quem lançou.
        </p>
      </div>
    );
  } else if (passo === "trabalhador") {
    corpo = (
      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input autoFocus value={buscaFunc} onChange={(e) => setBuscaFunc(e.target.value)} className="pl-9 min-h-[44px]"
            placeholder="Nome, matrícula ou CPF" aria-label="Pesquisar trabalhador" />
        </div>
        {buscaFunc && (
          <div className="rounded-lg border divide-y max-h-64 overflow-y-auto" role="listbox" aria-label="Trabalhadores">
            {funcsFiltrados.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">Sua pesquisa não retornou resultados.</p>
            ) : funcsFiltrados.map((f) => (
              <button key={f.id} type="button" role="option" aria-selected={r.funcionarioId === f.id}
                onClick={() => { mudar({ funcionarioId: f.id, anterior: null }); setBuscaFunc(""); }}
                className="w-full text-left px-3 py-2.5 min-h-[48px] hover:bg-accent transition-colors">
                <span className="block text-sm font-semibold leading-snug">{f.matricula ? `${f.matricula} - ` : ""}{f.nome}</span>
                <span className="block text-[11px] uppercase text-muted-foreground">{f.cargo || "Sem cargo cadastrado"}</span>
              </button>
            ))}
          </div>
        )}
        {CartaoFuncionario()}
      </div>
    );
  } else if (passo === "tipo") {
    corpo = (
      <div className="space-y-3">
        {CartaoFuncionario()}
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de movimentação">
          {TIPOS_DE_MOVIMENTACAO.map((t) => {
            const Icone = ICONE_DO_TIPO[t.value];
            const escolhido = r.tipo === t.value;
            return (
              <button key={t.value} type="button" role="radio" aria-checked={escolhido}
                onClick={() => mudar({ tipo: t.value, anterior: null, epi: null, motivo: "" })}
                className={`rounded-lg border-2 p-3 text-left min-h-[88px] transition-colors ${escolhido ? "border-primary bg-primary/10" : "border-border hover:bg-accent"}`}>
                <Icone className={`w-5 h-5 mb-1 ${escolhido ? "text-primary" : "text-muted-foreground"}`} />
                <span className="block text-sm font-semibold">{t.label}</span>
                <span className="block text-[11px] text-muted-foreground leading-snug">{t.descricao}</span>
              </button>
            );
          })}
        </div>
        {props.onDevolucao && (
          <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 inline-flex items-center gap-1"
            onClick={() => props.onDevolucao?.(r.funcionarioId)}>
            <Undo2 className="w-3.5 h-3.5" /> Registrar devolução de EPI
          </button>
        )}
      </div>
    );
  } else if (passo === "epi" && tipo) {
    corpo = (
      <div className="space-y-4">
        {precisaDeEntregaAnterior(tipo) && (
          <div className="space-y-2">
            <Label>{tipo === "substituicao" ? "EPI anterior (o que será substituído)" : "EPI que o trabalhador recebeu"}</Label>
            {ListaEmPosse()}
          </div>
        )}
        {saiDoEstoque(tipo) && (
          <div className="space-y-2">
            <Label>{tipo === "substituicao" ? "Novo EPI" : "EPI"}</Label>
            <p className="text-[11px] text-muted-foreground">É possível pesquisar o EPI por nome, CA ou fabricante.</p>
            {r.epi ? (
              <div className="space-y-2">
                {CartaoEpi({ epi: epiDaOperacao, titulo: tipo === "substituicao" ? "Novo EPI" : "EPI" })}
                <Button type="button" variant="outline" size="sm" onClick={() => mudar({ epi: null })}>Trocar EPI</Button>
              </div>
            ) : BuscaEpi()}
          </div>
        )}
      </div>
    );
  } else if (passo === "dados" && tipo && rotulos) {
    corpo = (
      <div className="space-y-4">
        <div className="grid gap-1.5">
          <Label htmlFor="mov-qtd">Quantidade</Label>
          <Input id="mov-qtd" type="number" inputMode="numeric" min={1} max={r.anterior ? disponivelDaEntrega(r.anterior) : undefined}
            value={r.quantidade} className="w-28 min-h-[44px]" onChange={(e) => mudar({ quantidade: e.target.value })} />
          {r.anterior && precisaDeEntregaAnterior(tipo) && (
            <p className="text-[11px] text-muted-foreground" data-testid="disponivel-anterior">
              Com o trabalhador: {disponivelDaEntrega(r.anterior)} de {r.anterior.quantidade} unidade(s) desta entrega.
            </p>
          )}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="mov-data">{rotulos.data}</Label>
          <Input id="mov-data" type="date" value={r.data} max={hojeLocal()} className="min-h-[44px]"
            onChange={(e) => mudar({ data: e.target.value })} />
        </div>
        {tipo === "entrega" && (
          <>
            <div className="grid gap-1.5">
              <Label>CA</Label>
              <p className="text-sm font-mono" data-testid="ca-da-entrega">{epiDaOperacao?.ca || "—"}</p>
            </div>
            <div className="grid gap-1.5">
              <Label>Responsável pela entrega</Label>
              <p className="text-sm">{responsavel || "Usuário conectado"}</p>
            </div>
          </>
        )}
        {rotulos.motivo && (
          <div className="grid gap-1.5">
            <Label htmlFor="mov-motivo">{rotulos.motivo}</Label>
            <Textarea id="mov-motivo" value={r.motivo} rows={3} onChange={(e) => mudar({ motivo: e.target.value })}
              placeholder={tipo === "dano" ? "Ex.: casco trincado, jugular rompida" : tipo === "perda" ? "Ex.: extraviado no alojamento" : "Ex.: desgaste, CA vencido"} />
          </div>
        )}
      </div>
    );
  } else if (passo === "conferencia" && tipo) {
    corpo = (
      <div className="space-y-3">
        <dl className="rounded-lg border divide-y text-sm" data-testid="conferencia">
          {linhasDaConferencia().map(([k, v]) => (
            <div key={k} className="grid grid-cols-[9.5rem_1fr] gap-2 px-3 py-2">
              <dt className="text-muted-foreground">{k}</dt><dd className="font-medium break-words">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">{efeitoNoEstoque(tipo)}</p>
      </div>
    );
  } else if (passo === "assinatura" && tipo) {
    corpo = (
      <div className="space-y-3">
        <div className="rounded-lg border bg-muted/30 p-3 text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <span className="text-muted-foreground">Funcionário</span><span className="font-semibold">{funcionario?.nome}</span>
          <span className="text-muted-foreground">Movimentação</span><span>{rotuloDoTipo(tipo)}</span>
          <span className="text-muted-foreground">Equipamento</span><span>{tipo === "substituicao" ? r.epi?.nome : epiDaOperacao ? nomeDoEpi(epiDaOperacao) : "—"}</span>
          <span className="text-muted-foreground">Quantidade</span><span>{r.quantidade}</span>
          <span className="text-muted-foreground">Data</span><span>{fmtData(r.data)}</span>
        </div>
        <SignatureCanvas key={sigKey} ref={sigRef} label="Assinatura do trabalhador" height={220} />
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setSigKey((k) => k + 1)}>
            <RefreshCw className="w-4 h-4 mr-1" /> Refazer
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!salvando) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg w-full max-h-[100dvh] sm:max-h-[92vh] h-[100dvh] sm:h-auto flex flex-col gap-0 p-0">
        <DialogHeader className="px-4 pt-4 pb-3 border-b text-left">
          <DialogTitle>Nova movimentação de EPI</DialogTitle>
          <DialogDescription className="text-xs">
            {registradoId ? "Concluído" : `Passo ${indice + 1} de ${PASSOS.length} · ${TITULO_DO_PASSO[passo]}`}
          </DialogDescription>
          {!registradoId && (
            <ol className="flex gap-1 pt-2" aria-hidden>
              {PASSOS.map((p, i) => (
                <li key={p} className={`h-1 flex-1 rounded-full ${i <= indice ? "bg-primary" : "bg-muted"}`} />
              ))}
            </ol>
          )}
        </DialogHeader>
        <div className="flex-1 overflow-y-auto px-4 py-4">{corpo}</div>
        {aviso && (
          <p role="alert" className="mx-4 mb-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{aviso}</p>
        )}
        <div className="flex gap-2 border-t px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
          {registradoId ? (
            <Button className="flex-1 min-h-[44px]" onClick={() => onOpenChange(false)}>Fechar</Button>
          ) : (
            <>
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={indice === 0 ? () => onOpenChange(false) : voltar} disabled={salvando}>
                <ArrowLeft className="w-4 h-4 mr-1" />{indice === 0 ? "Cancelar" : "Voltar"}
              </Button>
              {passo === "assinatura" ? (
                <Button type="button" className="flex-1 min-h-[44px]" onClick={confirmar} disabled={salvando}>
                  {salvando ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Check className="w-4 h-4 mr-1" />}
                  {salvando ? "Registrando..." : "Confirmar e registrar"}
                </Button>
              ) : (
                <Button type="button" className="flex-1 min-h-[44px]" onClick={avancar}>
                  {passo === "conferencia" ? "Ir para a assinatura" : "Avançar"}<ArrowRight className="w-4 h-4 ml-1" />
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
