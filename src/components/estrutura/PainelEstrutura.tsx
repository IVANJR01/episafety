import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, Plus, Search } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { mensagemErro } from "@/lib/erroSupabase";
import { proximoCodigoGes } from "@/lib/sstEstrutura";
import {
  colaboradoresDaFuncao, colaboradoresDoGes, colaboradoresDoSetor, funcoesSemelhantes, gesPorFuncao, mudancaDeGes,
  nomesSemelhantes, rotuloGes, sugerirDescricoes, sugerirGesParaFuncao, textoReal, trocaDeGes,
} from "@/lib/estruturaEmpresa";
import { chaveDoNome } from "@/lib/duplicadosCadastro";
import { AvisoDuplicidadeFuncao } from "./DuplicidadeFuncao";
import type { EstruturaEmpresa } from "@/hooks/useEstruturaEmpresa";
import { CodigoGes, MarcaPendente, NumeroColaboradores, NumerosDoGes, SeloSugestao } from "./partes";

export type AlvoEdicao =
  | { tipo: "setor"; id: string }
  | { tipo: "funcao"; id?: string; setorId?: string | null }
  | { tipo: "ges"; id?: string };

interface Props {
  alvo: AlvoEdicao | null;
  estrutura: EstruturaEmpresa;
  onFechar: () => void;
  onTrocar: (alvo: AlvoEdicao) => void;
  onAdicionarFuncoes: (setorId: string) => void;
}

/**
 * Painel lateral de edição: um item por vez, sem janela sobre janela.
 *
 * Toda gravação aqui exige que o banco aceite (as "gravações confirmadas" do
 * useNucleoMestreSst). Se recusar, a mensagem do banco aparece no próprio
 * painel; não existe "salvo" que não esteja no banco.
 */
export function PainelEstrutura({ alvo, estrutura, onFechar, onTrocar, onAdicionarFuncoes }: Props) {
  const titulo = !alvo ? "" : alvo.tipo === "setor" ? "Setor"
    : alvo.tipo === "funcao" ? (alvo.id ? "Função" : "Nova função")
      : (alvo.id ? "Grupo de exposição (GES)" : "Novo grupo de exposição (GES)");
  return (
    <Sheet open={!!alvo} onOpenChange={(aberto) => { if (!aberto) onFechar(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg"
        onOpenAutoFocus={(e) => e.preventDefault()}>
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle>{titulo}</SheetTitle>
          <SheetDescription>As alterações só valem depois de “Salvar”.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 px-5 py-4">
          {alvo?.tipo === "setor" && (
            <FormSetor key={alvo.id} setorId={alvo.id} estrutura={estrutura} onTrocar={onTrocar}
              onAdicionarFuncoes={onAdicionarFuncoes} />
          )}
          {alvo?.tipo === "funcao" && (
            <FormFuncao key={alvo.id ?? `nova-${alvo.setorId ?? ""}`} funcaoId={alvo.id}
              setorInicial={alvo.setorId ?? null} estrutura={estrutura} onTrocar={onTrocar} />
          )}
          {alvo?.tipo === "ges" && (
            <FormGes key={alvo.id ?? "novo"} gesId={alvo.id} estrutura={estrutura} onTrocar={onTrocar} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/* ─── Mensagens de resultado ─────────────────────────────────────────────── */

type Resultado = { tipo: "ok" | "erro" | "parcial"; texto: string } | null;

function MensagemResultado({ resultado }: { resultado: Resultado }) {
  if (!resultado) return null;
  const ok = resultado.tipo === "ok";
  return (
    <div role={ok ? "status" : "alert"} className={
      ok ? "flex gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
        : "flex gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
    }>
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
      <span>{resultado.texto}</span>
    </div>
  );
}

function AvisoSemelhantes({ nome, itens, ignorarId, rotulo }: {
  nome: string; itens: { id: string; nome?: string | null }[]; ignorarId?: string; rotulo: string;
}) {
  const parecidos = nomesSemelhantes(nome, itens, ignorarId);
  if (parecidos.length === 0) return null;
  return (
    <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
      {parecidos[0].tipo === "igual" ? `Já existe ${rotulo} com este nome: ` : `Nome parecido com: `}
      {parecidos.slice(0, 3).map((p) => p.item.nome).join(", ")}.
    </p>
  );
}

/* ─── Setor ──────────────────────────────────────────────────────────────── */

function FormSetor({ setorId, estrutura, onTrocar, onAdicionarFuncoes }: {
  setorId: string; estrutura: EstruturaEmpresa; onTrocar: (a: AlvoEdicao) => void; onAdicionarFuncoes: (id: string) => void;
}) {
  const { dados, arvore, nucleo } = estrutura;
  const no = arvore.setores.find((s) => s.setor.id === setorId);
  const [nome, setNome] = useState(no?.setor.nome ?? "");
  const [salvando, setSalvando] = useState(false);
  const [resultado, setResultado] = useState<Resultado>(null);

  if (!no) return <p className="text-sm text-muted-foreground">Este setor não foi encontrado. Ele pode ter sido removido.</p>;
  const contagem = colaboradoresDoSetor(dados, no.setor);
  const mudouNome = nome.trim() !== no.setor.nome.trim();

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim()) { setResultado({ tipo: "erro", texto: "O nome do setor não pode ficar em branco." }); return; }
    setSalvando(true);
    setResultado(null);
    try {
      await nucleo.salvarSetorNoBanco({ id: no.setor.id, nome: nome.trim() } as any);
    } catch (err) {
      setResultado({ tipo: "erro", texto: `Não foi salvo. ${mensagemErro(err, "setor")}` });
      setSalvando(false);
      return;
    }
    // O ambiente por trás do setor leva o mesmo nome (é assim que a tela atual grava).
    if (no.setor.ambiente_id) {
      try {
        await nucleo.salvarAmbienteNoBanco({ id: no.setor.ambiente_id, nome: nome.trim() } as any);
      } catch (err) {
        setResultado({
          tipo: "parcial",
          texto: `O setor foi renomeado, mas o ambiente ligado a ele continua com o nome antigo. ${mensagemErro(err, "ambiente")}`,
        });
        setSalvando(false);
        return;
      }
    }
    setResultado({ tipo: "ok", texto: "Setor salvo." });
    setSalvando(false);
  };

  return (
    <form onSubmit={salvar} className="space-y-5">
      <div>
        <Label htmlFor="setor-nome">Nome do setor</Label>
        <Input id="setor-nome" value={nome} onChange={(e) => setNome(e.target.value)} className="mt-1" />
        {mudouNome && <AvisoSemelhantes nome={nome} itens={dados.setores} ignorarId={no.setor.id} rotulo="um setor" />}
        {mudouNome && contagem.quantidade > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            Os {contagem.quantidade} colaboradores contados aqui têm “{no.setor.nome}” escrito no próprio cadastro.
            Renomear o setor não altera o cadastro deles, e a contagem pelo nome pode cair.
          </p>
        )}
      </div>

      <MensagemResultado resultado={resultado} />
      <Button type="submit" disabled={salvando || !mudouNome} className="w-full sm:w-auto">
        {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />} Salvar
      </Button>

      <section className="space-y-2 border-t pt-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Funções ({no.funcoes.length})</h3>
          <Button type="button" size="sm" variant="outline" onClick={() => onAdicionarFuncoes(no.setor.id)}>
            <Plus className="mr-1 h-4 w-4" aria-hidden /> Adicionar funções
          </Button>
        </div>
        {no.funcoes.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma função.</p>}
        <ul className="divide-y rounded-md border">
          {no.funcoes.map((nf) => (
            <li key={nf.funcao.id}>
              <button type="button" onClick={() => onTrocar({ tipo: "funcao", id: nf.funcao.id })}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50">
                <span className="min-w-0 break-words">{nf.funcao.nome}</span>
                {nf.ges.length ? <span className="shrink-0 text-xs text-muted-foreground">{nf.ges.map((g) => g.codigo).join(", ")}</span>
                  : <MarcaPendente>Sem GES</MarcaPendente>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2 border-t pt-4">
        <h3 className="text-sm font-semibold">Grupos de exposição</h3>
        {no.ges.length === 0 && <p className="text-sm text-muted-foreground">Nenhum GES neste setor.</p>}
        {no.ges.map((g) => (
          <button key={g.id} type="button" onClick={() => onTrocar({ tipo: "ges", id: g.id })}
            className="block w-full rounded-md border px-3 py-2 text-left hover:bg-muted/50">
            <span className="text-sm font-medium">{rotuloGes(g)}</span>
            <NumerosDoGes contagem={colaboradoresDoGes(dados, g)} className="mt-0.5" />
          </button>
        ))}
      </section>

      <section className="space-y-1 border-t pt-4">
        <h3 className="text-sm font-semibold">Colaboradores</h3>
        <NumeroColaboradores contagem={contagem} />
      </section>
    </form>
  );
}

/* ─── Função ─────────────────────────────────────────────────────────────── */

const SEM_GES = "__sem_ges__";
/** Função em mais de um GES (cadastro antigo): o padrão é não mexer. */
const MANTER = "__manter__";
const SEM_SETOR = "__sem_setor__";

function FormFuncao({ funcaoId, setorInicial, estrutura, onTrocar }: {
  funcaoId?: string; setorInicial: string | null; estrutura: EstruturaEmpresa; onTrocar: (a: AlvoEdicao) => void;
}) {
  const { dados, nucleo } = estrutura;
  const funcao = funcaoId ? dados.funcoes.find((f) => f.id === funcaoId) : undefined;
  const gesAtuais = funcaoId ? gesPorFuncao(dados).get(funcaoId) ?? [] : [];

  const [nome, setNome] = useState(funcao?.nome ?? "");
  const [setorId, setSetorId] = useState<string>(funcao?.setor_id ?? setorInicial ?? "");
  const [descricao, setDescricao] = useState(textoReal(funcao?.descricao_atividades));
  // O GES começa exatamente como está no cadastro. Só muda por ação da pessoa.
  const gesInicial = gesAtuais.length === 1 ? gesAtuais[0].id : gesAtuais.length > 1 ? MANTER : SEM_GES;
  const [gesId, setGesId] = useState<string>(gesInicial);
  const [confirmouDuplicidade, setConfirmouDuplicidade] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [resultado, setResultado] = useState<Resultado>(null);

  if (funcaoId && !funcao) return <p className="text-sm text-muted-foreground">Esta função não foi encontrada. Ela pode ter sido removida.</p>;

  const sugestoesGes = sugerirGesParaFuncao(dados, setorId || null, funcaoId);
  const sugestoesTexto = sugerirDescricoes(dados, nome, funcaoId).filter((t) => t !== descricao.trim());
  const gesOrdenados = [...dados.ges].sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), "pt-BR", { numeric: true }));
  const mudanca = mudancaDeGes(gesAtuais,
    gesId === MANTER ? "manter" : gesId === SEM_GES ? null : dados.ges.find((g) => g.id === gesId) ?? "manter");
  // Duplicidade: só conta quando o nome é novo (função nova ou renomeada).
  const nomeMudou = !funcao || chaveDoNome(nome) !== chaveDoNome(funcao.nome);
  const semelhantes = nomeMudou ? funcoesSemelhantes(dados, nome, funcaoId) : [];
  const duplicidadePendente = semelhantes.length > 0 && !confirmouDuplicidade;

  const gravar = async (continuar: boolean) => {
    if (!nome.trim()) { setResultado({ tipo: "erro", texto: "Informe o nome da função." }); return; }
    if (duplicidadePendente) {
      setResultado({ tipo: "erro", texto: "Já existe função com nome igual ou parecido. Abra a já cadastrada ou confirme que é outra função." });
      return;
    }
    setSalvando(true);
    setResultado(null);
    let salva: any;
    try {
      salva = await nucleo.salvarFuncaoNoBanco({
        id: funcaoId, nome: nome.trim(), setor_id: setorId || null, descricao_atividades: descricao.trim() || null,
      } as any);
    } catch (err) {
      setResultado({ tipo: "erro", texto: `Não foi salva. ${mensagemErro(err, "função")}` });
      setSalvando(false);
      return;
    }
    // GES: só muda se a pessoa mudou a escolha.
    const escolhido = gesId === SEM_GES || gesId === MANTER ? null : gesId;
    if (mudanca.tipo !== "manter") {
      try {
        for (const op of trocaDeGes(dados, salva.id, escolhido)) {
          await nucleo.definirFuncoesDoGes({ ...op, _silencioso: true } as any);
        }
      } catch (err) {
        setResultado({
          tipo: "parcial",
          texto: `A função foi salva, mas o GES não foi alterado. ${mensagemErro(err, "GES")}`,
        });
        setSalvando(false);
        return;
      }
    }
    setSalvando(false);
    if (continuar) {
      // Mantém o setor: é o caso de cadastrar várias funções do mesmo setor.
      setNome("");
      setDescricao("");
      setGesId(SEM_GES);
      setConfirmouDuplicidade(false);
      setResultado({ tipo: "ok", texto: `“${nome.trim()}” salva. Cadastre a próxima.` });
      document.getElementById("funcao-nome")?.focus();
    } else if (!funcaoId) {
      onTrocar({ tipo: "funcao", id: salva.id });
    } else {
      setResultado({ tipo: "ok", texto: "Função salva." });
    }
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); gravar(false); }} className="space-y-5">
      <div>
        <Label htmlFor="funcao-nome">Nome da função</Label>
        <Input id="funcao-nome" value={nome} className="mt-1"
          onChange={(e) => { setNome(e.target.value); setConfirmouDuplicidade(false); }} />
        <div className="mt-2">
          <AvisoDuplicidadeFuncao
            semelhantes={semelhantes}
            onUsar={(id) => onTrocar({ tipo: "funcao", id })}
            rotuloUsar="Abrir a já cadastrada"
            confirmado={confirmouDuplicidade}
            onConfirmar={setConfirmouDuplicidade}
            idConfirmacao="funcao-confirmar-duplicidade"
          />
        </div>
      </div>

      <div>
        <Label>Setor</Label>
        <Select value={setorId || SEM_SETOR} onValueChange={(v) => setSetorId(v === SEM_SETOR ? "" : v)}>
          <SelectTrigger className="mt-1" aria-label="Setor"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={SEM_SETOR}>Sem setor</SelectItem>
            {[...dados.setores].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div>
        <Label htmlFor="funcao-descricao">Descrição das atividades</Label>
        <Textarea id="funcao-descricao" value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={4} className="mt-1"
          placeholder="O que a pessoa faz no dia a dia." />
        {sugestoesTexto.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {sugestoesTexto.slice(0, 2).map((t) => (
              <div key={t} className="rounded-md border border-dashed p-2 text-xs">
                <div className="mb-1 flex items-center gap-2"><SeloSugestao /> já escrita para outra função com este nome</div>
                <p className="line-clamp-3 text-muted-foreground">{t}</p>
                <button type="button" className="mt-1 font-medium text-primary hover:underline" onClick={() => setDescricao(t)}>
                  Usar este texto (editável)
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <Label>Grupo de exposição (GES)</Label>
        <Select value={gesId} onValueChange={setGesId}>
          <SelectTrigger className="mt-1" aria-label="Grupo de exposição"><SelectValue /></SelectTrigger>
          <SelectContent>
            {gesAtuais.length > 1 && (
              <SelectItem value={MANTER}>Manter como está ({gesAtuais.map((g) => g.codigo).join(", ")})</SelectItem>
            )}
            <SelectItem value={SEM_GES}>Sem GES (decidir depois)</SelectItem>
            {gesOrdenados.map((g) => <SelectItem key={g.id} value={g.id}>{rotuloGes(g)}</SelectItem>)}
          </SelectContent>
        </Select>
        {gesAtuais.length > 1 && mudanca.tipo === "manter" && (
          <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
            Hoje esta função está em {gesAtuais.length} grupos ({gesAtuais.map(rotuloGes).join(", ")}). Nada muda se você não escolher outro.
          </p>
        )}
        {mudanca.tipo === "transferir" && (
          <p role="note" className="mt-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            Transferência: esta função vai <strong>sair de {mudanca.de.map(rotuloGes).join(", ")}</strong> e entrar em <strong>{rotuloGes(mudanca.para)}</strong> ao salvar.
          </p>
        )}
        {mudanca.tipo === "sair" && (
          <p role="note" className="mt-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            Esta função vai <strong>sair de {mudanca.de.map(rotuloGes).join(", ")}</strong> e ficar sem GES ao salvar.
          </p>
        )}
        {sugestoesGes.length > 0 && (
          <ul className="mt-2 space-y-1">
            {sugestoesGes.map((s) => (
              <li key={s.ges.id} className="flex flex-wrap items-center gap-2 text-xs">
                <SeloSugestao />
                <span>{rotuloGes(s.ges)} — {s.motivo}.</span>
                {gesId !== s.ges.id && (
                  <button type="button" className="min-h-9 px-1 font-medium text-primary hover:underline" onClick={() => setGesId(s.ges.id)}>
                    Escolher
                  </button>
                )}
              </li>
            ))}
            <li className="text-xs text-muted-foreground">
              Mesmo setor não quer dizer mesma exposição. Confirme antes de salvar.
            </li>
          </ul>
        )}
        <button type="button" className="mt-1 min-h-9 text-xs font-medium text-primary hover:underline" onClick={() => onTrocar({ tipo: "ges" })}>
          Criar um GES novo
        </button>
      </div>

      {funcao && (
        <div className="border-t pt-4">
          <NumeroColaboradores contagem={colaboradoresDaFuncao(dados, funcao)} />
        </div>
      )}

      <MensagemResultado resultado={resultado} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={salvando || duplicidadePendente}>
          {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />} Salvar
        </Button>
        {!funcaoId && (
          <Button type="button" variant="outline" disabled={salvando || duplicidadePendente} onClick={() => gravar(true)}>
            <Plus className="mr-1 h-4 w-4" aria-hidden /> Salvar e adicionar outra
          </Button>
        )}
      </div>
    </form>
  );
}

/* ─── GES ────────────────────────────────────────────────────────────────── */

function FormGes({ gesId, estrutura, onTrocar }: {
  gesId?: string; estrutura: EstruturaEmpresa; onTrocar: (a: AlvoEdicao) => void;
}) {
  const navigate = useNavigate();
  const { dados, nucleo } = estrutura;
  const ges = gesId ? dados.ges.find((g) => g.id === gesId) : undefined;
  const bruto: any = gesId ? (nucleo.gesList as any[]).find((g) => g.id === gesId) : undefined;
  const codigo = ges?.codigo || proximoCodigoGes(dados.ges.map((g) => g.codigo));
  const funcoesDoGrupo = useMemo(
    () => (gesId ? dados.gesFuncoes.filter((v) => v.ghe_id === gesId && v.funcao_id).map((v) => v.funcao_id as string) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gesId],
  );

  const nomeInicial = ges && String(ges.nome ?? "").trim().toLowerCase() !== String(ges.codigo ?? "").trim().toLowerCase() ? String(ges.nome) : "";
  const [nome, setNome] = useState(nomeInicial);
  const [trabalhadores, setTrabalhadores] = useState(
    ges?.trabalhadoresInformados === null || ges?.trabalhadoresInformados === undefined ? "" : String(ges.trabalhadoresInformados),
  );
  const [marcadas, setMarcadas] = useState<string[]>(funcoesDoGrupo);
  const [busca, setBusca] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [resultado, setResultado] = useState<Resultado>(null);
  const [idSalvo, setIdSalvo] = useState<string | undefined>(gesId);

  useEffect(() => { setMarcadas(funcoesDoGrupo); }, [funcoesDoGrupo]);

  if (gesId && !ges) return <p className="text-sm text-muted-foreground">Este GES não foi encontrado. Ele pode ter sido removido.</p>;

  const gesDaFuncao = gesPorFuncao(dados);
  const nomeSetor = new Map(dados.setores.map((s) => [s.id, s.nome]));
  /* Sugestão: função sem GES de um setor que este grupo já tem. Só marca o selo — nunca a caixa. */
  const setoresDoGrupo = new Set(
    dados.funcoes.filter((f) => funcoesDoGrupo.includes(f.id) && f.setor_id).map((f) => f.setor_id as string),
  );
  dados.gesSetores.filter((v) => v.ghe_id === gesId && v.setor_id).forEach((v) => setoresDoGrupo.add(v.setor_id as string));

  const termo = busca.trim().toLowerCase();
  const grupos = new Map<string, typeof dados.funcoes>();
  for (const f of dados.funcoes) {
    if (termo && !f.nome.toLowerCase().includes(termo)) continue;
    const chave = f.setor_id && nomeSetor.has(f.setor_id) ? f.setor_id : "";
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave)!.push(f);
  }
  const ordemGrupos = [...grupos.entries()].sort(([a], [b]) => {
    const pa = setoresDoGrupo.has(a) ? 0 : 1;
    const pb = setoresDoGrupo.has(b) ? 0 : 1;
    return pa - pb || (nomeSetor.get(a) || "~").localeCompare(nomeSetor.get(b) || "~", "pt-BR");
  });

  const alternar = (id: string, marcar: boolean) =>
    setMarcadas((prev) => (marcar ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = trabalhadores.trim();
    if (t !== "" && (!/^\d+$/.test(t))) { setResultado({ tipo: "erro", texto: "Nº de trabalhadores: use só números (ou deixe em branco)." }); return; }
    setSalvando(true);
    setResultado(null);
    let salvo: any;
    try {
      salvo = await nucleo.salvarGesNoBanco({
        id: idSalvo, codigo, nome: nome.trim() || codigo,
        trabalhadores: t === "" ? null : Number(t),
        // Preserva o que o painel não mostra: o espelho em ghe_ges gravaria vazio.
        ...(bruto ? { criterio_agrupamento: bruto.criterio_agrupamento ?? null, descricao: bruto.descricao ?? null } : {}),
      } as any);
      setIdSalvo(salvo.id);
    } catch (err) {
      setResultado({ tipo: "erro", texto: `Não foi salvo. ${mensagemErro(err, "GES")}` });
      setSalvando(false);
      return;
    }
    const mudouFuncoes = marcadas.length !== funcoesDoGrupo.length || marcadas.some((m) => !funcoesDoGrupo.includes(m));
    if (mudouFuncoes) {
      try {
        await nucleo.definirFuncoesDoGes({ ges_id: salvo.id, funcao_ids: marcadas, _silencioso: true } as any);
      } catch (err) {
        setResultado({ tipo: "parcial", texto: `O grupo foi salvo, mas as funções não foram alteradas. ${mensagemErro(err, "GES")}` });
        setSalvando(false);
        return;
      }
    }
    setSalvando(false);
    if (!gesId) { onTrocar({ tipo: "ges", id: salvo.id }); return; }
    setResultado({ tipo: "ok", texto: "Grupo salvo." });
  };

  const contagem = ges ? colaboradoresDoGes(dados, ges) : null;

  return (
    <form onSubmit={salvar} className="space-y-5">
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Código</span>
        <CodigoGes ges={{ id: gesId ?? "", codigo }} className="text-sm" />
      </div>
      <div>
        <Label htmlFor="ges-nome">Nome do grupo</Label>
        <Input id="ges-nome" value={nome} onChange={(e) => setNome(e.target.value)} className="mt-1"
          placeholder="Ex.: COSTURA" />
        {nome.trim() && !gesId && (
          <AvisoSemelhantes nome={nome} itens={dados.ges.map((g) => ({ id: g.id, nome: g.nome }))} rotulo="um grupo" />
        )}
      </div>
      <div>
        <Label htmlFor="ges-trab">Nº de trabalhadores expostos (informado)</Label>
        <Input id="ges-trab" inputMode="numeric" value={trabalhadores} onChange={(e) => setTrabalhadores(e.target.value)}
          className="mt-1 w-32" placeholder="—" />
        {contagem && (
          <p className="mt-1 text-xs text-muted-foreground">
            Com este GES no cadastro de colaboradores: <strong className="text-foreground">{contagem.vinculados.quantidade}</strong>.
            Em branco = não informado.
          </p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <Label>Funções do grupo ({marcadas.length})</Label>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Marque só funções com a mesma exposição. Pertencer ao mesmo setor não basta.
        </p>
        <div className="relative mt-2">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar função…" className="pl-8"
            aria-label="Buscar função" />
        </div>
        <div className="mt-2 max-h-80 overflow-y-auto rounded-md border">
          {ordemGrupos.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nenhuma função encontrada.</p>}
          {ordemGrupos.map(([sid, lista]) => (
            <div key={sid || "sem"}>
              <div className="sticky top-0 bg-muted px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {nomeSetor.get(sid) || "Sem setor"}
              </div>
              {[...lista].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((f) => {
                const outros = (gesDaFuncao.get(f.id) ?? []).filter((g) => g.id !== gesId);
                const marcada = marcadas.includes(f.id);
                const sugerida = !marcada && outros.length === 0 && !!f.setor_id && setoresDoGrupo.has(f.setor_id)
                  && !funcoesDoGrupo.includes(f.id);
                return (
                  <label key={f.id} className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-muted/40">
                    <Checkbox checked={marcada} onCheckedChange={(v) => alternar(f.id, v === true)} className="mt-0.5"
                      aria-label={f.nome} />
                    <span className="min-w-0 flex-1 text-sm">
                      {f.nome}
                      <span className="mt-0.5 flex flex-wrap gap-1.5">
                        {outros.length > 0 && (
                          <span className="text-xs text-muted-foreground">
                            hoje em {outros.map((g) => g.codigo).join(", ")}{marcada ? " — vai sair de lá" : ""}
                          </span>
                        )}
                        {sugerida && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><SeloSugestao /> mesmo setor, sem GES</span>}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <MensagemResultado resultado={resultado} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={salvando}>
          {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />} Salvar
        </Button>
        {gesId && (
          <Button type="button" variant="outline" onClick={() => navigate(`/cadastro/ghe/${gesId}/estrutura`)}>
            Riscos e EPIs <ExternalLink className="ml-1.5 h-3.5 w-3.5" aria-hidden />
          </Button>
        )}
      </div>

      {contagem && contagem.vinculados.colaboradores.length > 0 && (
        <section className="border-t pt-4">
          <h3 className="text-sm font-semibold">Colaboradores com este GES no cadastro</h3>
          <ul className="mt-1 columns-2 text-xs text-muted-foreground">
            {contagem.vinculados.colaboradores.map((c) => <li key={c.id}>{c.nome || "Sem nome"}</li>)}
          </ul>
        </section>
      )}
    </form>
  );
}
