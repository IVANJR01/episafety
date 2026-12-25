import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import NetworkErrorBoundary from "@/components/NetworkErrorBoundary";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { Plus, Trash2, Save, Send, Loader2, Camera, Image as ImageIcon, X, Search, ChevronDown, CalendarDays, UserRound } from "lucide-react";
import { toast } from "sonner";
import {
  ACCEPTED_IMG_TYPES, MAX_IMG_BYTES,
  compressImage, prepararImagemItem, buildItemImagePath, uploadItemImage,
  getSignedImageUrl, removeItemImage, descartarPreview, imagemDeTransferencia,
  buscarFotoDoAcervoPorCa,
} from "@/lib/solicitacaoMateriaisImagens";
import { enviarEmailSolicitacao, obterEmailsCompras, separarEmails } from "@/lib/solicitacaoMateriaisEmail";
import {
  nomeDoSolicitante, solicitanteAindaAutomatico, preenchidosNosDetalhes, itemTemNotas, dataBrasileira,
} from "@/lib/solicitacaoMateriaisFormulario";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  solicitacaoId: string | null;
  /**
   * `fechar` diz se a janela deve sair de cena. "Enviar solicitação" encerra o
   * trabalho e fecha; "Salvar rascunho" e um ponto de gravacao no meio do
   * caminho — a lista atualiza atras, mas o formulario continua aberto.
   */
  onSaved: (fechar: boolean) => void;
}

type ItemForm = {
  _key: string;
  id?: string;
  tipo_item: string;
  epi_id: string | null;
  nome_item: string;
  descricao: string;
  /** Certificado de Aprovação do EPI — só dígitos, é o que a consulta usa. */
  ca: string;
  /** Referência/modelo do material: código do fornecedor, modelo, placa. */
  referencia: string;
  unidade_medida: string;
  quantidade_solicitada: number;
  justificativa_item: string;
  observacoes: string;
  imagem_path: string | null;
  imagem_nome: string | null;
  imagem_tipo: string | null;
  imagem_tamanho: number | null;
  imagem_preview_url?: string | null;
  imagem_file?: File | null;
  /** Ja comprimida na escolha — evita decodificar a foto de novo ao salvar. */
  imagem_blob?: Blob | null;
  imagem_ext?: string;
  imagem_remove?: boolean;
};

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));

const emptyItem = (): ItemForm => ({
  _key: newKey(),
  tipo_item: "EPI",
  epi_id: null,
  nome_item: "",
  descricao: "",
  ca: "",
  referencia: "",
  unidade_medida: "un",
  quantidade_solicitada: 1,
  justificativa_item: "",
  observacoes: "",
  imagem_path: null,
  imagem_nome: null,
  imagem_tipo: null,
  imagem_tamanho: null,
  imagem_preview_url: null,
});

const emptyHead = () => ({
  titulo: "",
  unidade_id: "" as string,
  obra_id: "" as string,
  local_obra: "",
  setor: "",
  solicitante_nome: "",
  data_solicitacao: new Date().toISOString().slice(0, 10),
  data_necessidade: "",
  prioridade: "normal" as "baixa" | "normal" | "alta" | "urgente",
  justificativa: "",
  observacoes: "",
  /** O "Enviar para" desta solicitação, como texto: vírgula ou um por linha. */
  emails_destino: "",
});

export default function SolicitacaoMaterialFormDialog({ open, onOpenChange, solicitacaoId, onSaved }: Props) {
  const { user, empresaId } = useAuth();
  const [head, setHead] = useState(emptyHead());
  const [itens, setItens] = useState<ItemForm[]>([emptyItem()]);
  const [obras, setObras] = useState<{ id: string; nome: string }[]>([]);
  /** Filiais da empresa — `empresa_config` com empresa_pai_id apontando para ela. */
  const [unidades, setUnidades] = useState<{ id: string; nome: string }[]>([]);
  const [epis, setEpis] = useState<{ id: string; nome: string; ca: string | null }[]>([]);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string>("rascunho");
  const [rascunhoRecuperado, setRascunhoRecuperado] = useState(false);
  /*
   * O que ja foi gravado nesta abertura da janela.
   *
   * Sem isto, salvar rascunho duas vezes com a janela aberta criaria DUAS
   * solicitacoes: a segunda gravacao nao teria como saber que a primeira ja
   * existe — o id dela so chegaria ao componente por `solicitacaoId`, que e a
   * propriedade de quem abriu a janela e nao muda sozinha.
   *
   * O numero vem junto porque quem o gera e o banco, na criacao. Pedi-lo de
   * novo devolve o PROXIMO da sequencia, nao o desta solicitacao.
   */
  const [idSalvo, setIdSalvo] = useState<string | null>(null);
  const [numeroSalvo, setNumeroSalvo] = useState<string | null>(null);

  /**
   * Rascunho automático de solicitação NOVA.
   *
   * O formulário é longo e o único jeito de não perder o que foi digitado era
   * lembrar de clicar em "Salvar rascunho" — que grava no banco e exige título.
   * Sair para outra tela ou recarregar a página descartava tudo em silêncio.
   *
   * Guarda no proprio navegador, por empresa. Nao entra aqui a foto escolhida
   * (File e blob: URL nao sobrevivem a recarga) nem edicao de solicitacao ja
   * existente, que tem a versao do banco como fonte.
   */
  const chaveRascunho = `solicitacao_material_nova_${empresaId || "sem-empresa"}`;
  const userEmail = user?.email || "";

  /** Ja abre aberto quando algum dos campos opcionais tem conteudo — esconder
   *  o que foi preenchido faria a pessoa achar que se perdeu. */
  const temDetalhes = !!(
    head.local_obra?.trim() || head.setor?.trim()
    || head.justificativa?.trim() || head.observacoes?.trim()
  );
  const preenchidos = preenchidosNosDetalhes(head);

  /*
   * "Mais informações" abre por clique, e abre sozinha quando chega
   * conteúdo — solicitação existente carregada ou rascunho recuperado.
   * Antes era um <details> do navegador: texto miúdo, sem cara de botão, e
   * com o contorno preto de foco do Windows em volta da linha inteira.
   */
  const [detalhesAbertos, setDetalhesAbertos] = useState(false);

  /*
   * O nome do perfil, para o campo Solicitante. Sem ele vinha o pedaço do
   * e-mail ("ivanjr.tstconsultoria"), e era isso que saía no PDF e no
   * e-mail mandado ao fornecedor.
   */
  const [nomePerfil, setNomePerfil] = useState<string>("");
  useEffect(() => {
    if (!open || !user?.id) return;
    let vivo = true;
    (async () => {
      const { data } = await (supabase.from as any)("profiles")
        .select("nome").eq("user_id", user.id).maybeSingle();
      const nome = ((data as { nome?: string } | null)?.nome || "").trim();
      if (!vivo || !nome) return;
      setNomePerfil(nome);
      /* Só troca o valor automático; o que foi digitado ou recuperado fica. */
      if (!solicitacaoId) {
        setHead((h) => solicitanteAindaAutomatico(h.solicitante_nome, userEmail)
          ? { ...h, solicitante_nome: nome } : h);
      }
    })();
    return () => { vivo = false; };
  }, [open, user?.id, solicitacaoId, userEmail]);
  useEffect(() => { if (temDetalhes) setDetalhesAbertos(true); }, [temDetalhes]);

  /*
   * "Enviar para": a lista padrão da empresa entra uma vez por abertura,
   * quando a solicitação ainda não tem a sua. Depois disso, o que estiver no
   * campo é decisão de quem pede — inclusive apagar alguém.
   */
  const [padraoDestino, setPadraoDestino] = useState<string[]>([]);
  const preencheuDestino = useRef(false);
  useEffect(() => {
    preencheuDestino.current = false;
    if (!open || !empresaId) return;
    let vivo = true;
    obterEmailsCompras(empresaId).then((lista) => { if (vivo) setPadraoDestino(lista); });
    return () => { vivo = false; };
  }, [open, empresaId]);
  useEffect(() => {
    if (!open || loading || preencheuDestino.current || padraoDestino.length === 0) return;
    preencheuDestino.current = true;
    setHead((h) => ((h.emails_destino || "").trim() ? h : { ...h, emails_destino: padraoDestino.join(", ") }));
  }, [open, loading, padraoDestino]);
  const destino = separarEmails(head.emails_destino);
  const destinoEhPadrao =
    destino.validos.map((e) => e.toLowerCase()).sort().join(",") ===
    padraoDestino.map((e) => e.toLowerCase()).sort().join(",");

  /** Itens com a área de justificativa/observação aberta, pelo índice. */
  const [notasAbertas, setNotasAbertas] = useState<Set<number>>(new Set());
  const notasVisiveis = (idx: number, it: ItemForm) => notasAbertas.has(idx) || itemTemNotas(it);

  // Grava o rascunho a cada mudanca, so em solicitacao nova.
  useEffect(() => {
    // `idSalvo`: depois de "Salvar rascunho" a copia boa esta no banco.
    // Continuar gravando aqui faria a proxima "Nova Solicitacao" reaparecer
    // preenchida com o que ja virou solicitacao — parecendo duplicada.
    if (!open || solicitacaoId || idSalvo || !empresaId) return;
    try {
      const semArquivos = itens.map(({ imagem_file: _f, imagem_preview_url: _p, imagem_blob: _b, ...resto }) => resto);
      localStorage.setItem(chaveRascunho, JSON.stringify({ head, itens: semArquivos }));
    } catch { /* cota cheia ou modo restrito: rascunho e conveniencia, nao pode quebrar o formulario */ }
  }, [head, itens, open, solicitacaoId, idSalvo, empresaId, chaveRascunho]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      if (!empresaId) return;
      // As filiais ja estao cadastradas em Empresas / Unidades, e
      // solicitacoes_materiais ja tem a coluna unidade_id — o formulario e que
      // nunca as oferecia: so listava `obras`, que esta vazia nesta empresa.
      const [{ data: o }, { data: e }, { data: u }] = await Promise.all([
        (supabase.from as any)("obras").select("id, nome").eq("empresa_id", empresaId).order("nome"),
        supabase.from("epis").select("id, nome, ca").eq("empresa_id", empresaId).order("nome"),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase.from as any)("empresa_config").select("id, nome")
          .eq("empresa_pai_id", empresaId).order("nome"),
      ]);
      setObras((o as any[]) || []);
      setEpis((e as any[]) || []);
      setUnidades((u as { id: string; nome: string }[]) || []);
    })();
  }, [open, empresaId]);

  useEffect(() => {
    if (!open) return;
    // Janela nova, gravacao nova: sem isto, abrir "Nova Solicitacao" logo depois
    // de salvar um rascunho escreveria por cima da solicitacao anterior.
    setIdSalvo(null);
    setNumeroSalvo(null);
    if (!solicitacaoId) {
      const base = { ...emptyHead(), solicitante_nome: nomeDoSolicitante(null, userEmail) };
      let recuperado = false;
      try {
        const bruto = localStorage.getItem(chaveRascunho);
        if (bruto) {
          const d = JSON.parse(bruto) as { head?: typeof base; itens?: ItemForm[] };
          // Só restaura se houver algo digitado — rascunho vazio é ruído.
          const temConteudo = !!d.head?.titulo?.trim()
            || (d.itens || []).some((i) => (i.nome_item || "").trim());
          if (temConteudo) {
            setHead({ ...base, ...d.head });
            setItens((d.itens || []).length ? d.itens!.map((i) => ({ ...i, _key: newKey() })) : [emptyItem()]);
            recuperado = true;
          }
        }
      } catch { /* rascunho corrompido nao pode impedir de abrir o formulario */ }
      setRascunhoRecuperado(recuperado);
      if (!recuperado) {
        setHead(base);
        setItens([emptyItem()]);
      }
      setStatus("rascunho");
      return;
    }
    setRascunhoRecuperado(false);
    setLoading(true);
    (async () => {
      const { data: s } = await supabase.from("solicitacoes_materiais").select("*").eq("id", solicitacaoId).maybeSingle();
      const { data: is } = await supabase.from("solicitacoes_materiais_itens").select("*").eq("solicitacao_id", solicitacaoId).order("ordem");
      if (s) {
        setStatus((s as any).status);
        setHead({
          titulo: (s as any).titulo || "",
          unidade_id: (s as { unidade_id?: string }).unidade_id || "",
          obra_id: (s as any).obra_id || "",
          local_obra: (s as any).local_obra || "",
          setor: (s as any).setor || "",
          solicitante_nome: (s as any).solicitante_nome || "",
          data_solicitacao: (s as any).data_solicitacao,
          data_necessidade: (s as any).data_necessidade || "",
          prioridade: (s as any).prioridade,
          justificativa: (s as any).justificativa || "",
          observacoes: (s as any).observacoes || "",
          emails_destino: (s as any).emails_destino || "",
        });
      }
      setItens(((is as any[]) || []).map((i) => ({
        _key: newKey(),
        id: i.id,
        tipo_item: i.tipo_item,
        epi_id: i.epi_id,
        nome_item: i.nome_item,
        descricao: i.descricao || "",
        ca: i.ca || "",
        referencia: i.referencia || "",
        unidade_medida: i.unidade_medida,
        quantidade_solicitada: Number(i.quantidade_solicitada || 0),
        justificativa_item: i.justificativa_item || "",
        observacoes: i.observacoes || "",
        imagem_path: i.imagem_path || null,
        imagem_nome: i.imagem_nome || null,
        imagem_tipo: i.imagem_tipo || null,
        imagem_tamanho: i.imagem_tamanho ?? null,
        imagem_preview_url: null,
      })));
      if (!(is as any[])?.length) setItens([emptyItem()]);
      setLoading(false);
    })();
  }, [open, solicitacaoId, userEmail, chaveRascunho]);

  /**
   * Busca a URL assinada das fotos ja salvas.
   *
   * A dependencia precisa dizer "quais fotos ainda faltam resolver", nao apenas
   * quais existem. Com so os caminhos, reabrir a MESMA solicitacao dava a mesma
   * string de dependencia: o efeito nao rodava de novo, e como o recarregamento
   * dos itens zera o preview, as fotos ficavam para sempre no aviso "Imagem
   * anexada". Na primeira abertura apareciam; da segunda em diante, nunca mais.
   */
  const fotosPendentes = itens
    .map((i) => `${i.imagem_path || ""}${i.imagem_preview_url ? "#ok" : ""}`)
    .join("|");

  // Resolve signed URLs for existing item images when loaded
  useEffect(() => {
    (async () => {
      const targets = itens
        .map((it, idx) => ({ idx, path: it.imagem_path }))
        .filter((t) => t.path && !itens[t.idx].imagem_preview_url);
      if (!targets.length) return;
      const resolved = await Promise.all(targets.map((t) => getSignedImageUrl(t.path as string, 600)));
      setItens((prev) => prev.map((it, i) => {
        const found = targets.findIndex((t) => t.idx === i);
        if (found === -1) return it;
        // Essa URL assinada foi buscada para a foto que estava salva quando o
        // efeito disparou. Se nesse meio-tempo (é rede de verdade, demora) a
        // pessoa trocou a foto do item — já tem imagem_file ou preview novos —
        // aplicar aqui sobrescreveria a escolha nova pela antiga.
        if (it.imagem_file || it.imagem_preview_url) return it;
        return { ...it, imagem_preview_url: resolved[found] };
      }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fotosPendentes]);

  function updateItem(idx: number, patch: Partial<ItemForm>) {
    setItens((prev) => prev.map((it, i) => i === idx ? { ...it, ...patch } : it));
  }
  function pickEpi(idx: number, epiId: string) {
    const epi = epis.find((e) => e.id === epiId);
    if (!epi) return;
    updateItem(idx, { epi_id: epi.id, nome_item: epi.nome, ca: (epi.ca || "").replace(/\D/g, "") });
  }
  /*
   * O item novo entra no fim da lista — e a tela vai atras dele.
   *
   * Sem isso, "Adicionar item" numa solicitacao que ja tem dois itens punha o
   * cartao novo abaixo da dobra: medido, ele nascia a 1533 px numa janela de
   * 1100. Da onde a pessoa estava olhando nada mudava, e a impressao era de
   * que o item nao tinha sido criado, ou de que a tela tinha voltado para o
   * primeiro.
   */
  const [itemParaMostrar, setItemParaMostrar] = useState<number | null>(null);
  function addItem() {
    setItens((p) => {
      setItemParaMostrar(p.length);
      return [...p, emptyItem()];
    });
  }
  useEffect(() => {
    if (itemParaMostrar === null) return;
    // Depois do desenho do cartao novo, senao nao ha o que rolar ate.
    const id = requestAnimationFrame(() => {
      const cartao = document.querySelector<HTMLElement>(`[data-item-indice="${itemParaMostrar}"]`);
      cartao?.scrollIntoView({ behavior: "smooth", block: "center" });
      // O cursor ja no nome: e o unico campo obrigatorio do item, e e onde a
      // pessoa ia clicar em seguida de qualquer jeito.
      cartao?.querySelector<HTMLInputElement>('[data-campo="nome-item"]')?.focus({ preventScroll: true });
      setItemParaMostrar(null);
    });
    return () => cancelAnimationFrame(id);
  }, [itemParaMostrar]);

  function removeItem(idx: number) {
    const it = itens[idx];
    descartarPreview(it?.imagem_preview_url);
    if (it?.imagem_path) removeItemImage(it.imagem_path).catch(() => {});
    setItens((p) => p.filter((_, i) => i !== idx));
    /* As notas abertas são guardadas pelo índice: quem vinha depois do item
       removido sobe uma posição, e a marca tem que subir junto. */
    setNotasAbertas((s) => new Set([...s].filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i))));
  }

  /*
   * Consulta do CA no consultaca.com, ao sair do campo.
   *
   * A ligacao com o site ja existia no sistema (a funcao de borda `consulta-ca`
   * atende o Cadastro de EPIs e as Entregas); o que faltava era chegar aqui, e
   * a foto, que a funcao passou a trazer.
   *
   * Preenche so o que esta VAZIO. Quem digitou um nome proprio para o item
   * ("Protetor Auditivo Tipo Plug 3M Pomp Plus") nao quer ver isso trocado pelo
   * nome seco do certificado; e quem ja anexou a foto do fornecedor nao quer
   * ela substituida. O CA acrescenta o que falta, nao manda no que ja existe.
   */
  const [consultandoCa, setConsultandoCa] = useState<Record<number, boolean>>({});

  async function consultarCa(idx: number) {
    const item = itensRef.current[idx];
    if (!item) return;
    const numero = (item.ca || "").replace(/\D/g, "");
    // CA tem 4 a 6 digitos. Menos que isso e a pessoa ainda esta digitando.
    if (numero.length < 4) return;

    const jaTemFoto = !!(item.imagem_preview_url || item.imagem_path) && !item.imagem_remove;
    setConsultandoCa((p) => ({ ...p, [idx]: true }));
    try {
      const { data, error } = await supabase.functions.invoke("consulta-ca", {
        body: { ca: numero, comFoto: !jaTemFoto },
      });
      if (error) throw error;
      if (!data?.success || !data.data) {
        // A funcao de borda devolve justamente "CA X nao encontrado"; repetir a
        // mesma frase como descricao so faz o aviso dizer tudo duas vezes.
        const motivo = String(data?.error || "");
        const repetido = motivo.replace(/\s+/g, " ").toLowerCase().includes(`ca ${numero} não encontrado`);
        toast.error(`CA ${numero} não encontrado`, {
          description: repetido || !motivo ? "Confira o número no certificado." : motivo,
        });
        return;
      }
      const d = data.data as {
        nome?: string; situacao?: string; validade?: string; descricao?: string;
        foto?: { dataUrl: string; tipo: string } | null;
      };

      const atual = itensRef.current[idx];
      const remendo: Partial<ItemForm> = {};
      if (!atual?.nome_item?.trim() && d.nome) remendo.nome_item = d.nome;
      if (!atual?.observacoes?.trim() && d.descricao) remendo.observacoes = d.descricao;
      if (Object.keys(remendo).length) updateItem(idx, remendo);

      /*
       * A foto tem duas fontes, nesta ordem.
       *
       * 1. A página do CA no consultaca.com. É a fonte natural, mas ela não tem
       *    foto de todo certificado — o CA 37729, por exemplo, não tem: das 37
       *    imagens daquela página, nenhuma é do equipamento.
       *
       * 2. O acervo da própria empresa: a foto que alguém já anexou para o
       *    MESMO CA numa solicitação anterior. É melhor do que nenhuma e melhor
       *    do que uma foto achada por aí — é do produto que a empresa compra,
       *    escolhida por ela, e não depende de site de terceiro. No banco desta
       *    empresa há 15 CAs nessa situação, o 37729 entre eles.
       *
       * De onde a foto veio é dito em voz alta: foto que aparece sozinha sem
       * explicação faz duvidar se é do item certo.
       */
      let anexou: "consultaca" | "acervo" | null = null;
      if (!jaTemFoto && d.foto?.dataUrl) {
        const resposta = await fetch(d.foto.dataUrl);
        const blob = await resposta.blob();
        const ext = (d.foto.tipo.split("/")[1] || "jpg").replace(/[^a-z0-9]/gi, "");
        await handlePickImage(idx, new File([blob], `ca-${numero}.${ext}`, { type: d.foto.tipo }));
        anexou = "consultaca";
      } else if (!jaTemFoto && empresaId) {
        const doAcervo = await buscarFotoDoAcervoPorCa(empresaId, numero);
        if (doAcervo) {
          const url = await getSignedImageUrl(doAcervo.path, 300);
          if (url) {
            try {
              const blob = await (await fetch(url)).blob();
              if (blob.size > 0) {
                await handlePickImage(idx, new File([blob], doAcervo.nome, { type: blob.type || doAcervo.tipo }));
                anexou = "acervo";
              }
            } catch { /* plano B falhou: item fica sem foto, e só */ }
          }
        }
      }
      if (anexou === "acervo") {
        toast.info("Foto reaproveitada de uma solicitação anterior com o mesmo CA", {
          description: "O consultaca.com não tem foto deste CA.", duration: 7000,
        });
      }

      // A situacao do certificado e o que muda a decisao de comprar: um CA
      // vencido no pedido vira EPI que nao pode ser entregue.
      const vencido = /vencid|inv[áa]lid/i.test(d.situacao || "");
      const aviso = d.validade ? ` · validade ${d.validade.split("-").reverse().join("/")}` : "";
      if (vencido) toast.warning(`CA ${numero} está ${d.situacao}${aviso}`, { duration: 9000 });
      else toast.success(`CA ${numero}: ${d.nome || "encontrado"}${aviso}`);
    } catch (e: any) {
      toast.error("Não foi possível consultar o CA", { description: e?.message || "Tente de novo." });
    } finally {
      setConsultandoCa((p) => ({ ...p, [idx]: false }));
    }
  }

  async function handlePickImage(idx: number, file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/") && !ACCEPTED_IMG_TYPES.includes(file.type)) { toast.error("Formato inválido. Use uma imagem da câmera ou galeria."); return; }
    if (file.size > MAX_IMG_BYTES) { toast.error("Imagem acima de 20 MB."); return; }
    // A miniatura anterior deixa de existir aqui: sem devolver o endereco de
    // blob, o binario dela fica preso na memoria ate a aba fechar.
    descartarPreview(itens[idx]?.imagem_preview_url);
    updateItem(idx, {
      imagem_file: file,
      imagem_nome: file.name,
      imagem_tipo: file.type,
      imagem_tamanho: file.size,
      imagem_remove: false,
      imagem_preview_url: null,
    });
    try {
      // Uma decodificacao so: sai dali a miniatura da tela e o arquivo que vai
      // subir. O original nao e decodificado outra vez na hora de salvar.
      const { blob, type, ext, thumb } = await prepararImagemItem(file);
      updateItem(idx, {
        imagem_preview_url: thumb, imagem_blob: blob, imagem_ext: ext,
        imagem_tipo: type, imagem_tamanho: blob.size,
      });
    } catch {
      updateItem(idx, { imagem_preview_url: URL.createObjectURL(file) });
    }
  }

  function handleClearImage(idx: number) {
    const current = itens[idx];
    descartarPreview(current?.imagem_preview_url);
    if (current?.imagem_path) removeItemImage(current.imagem_path).catch(() => {});
    updateItem(idx, {
      imagem_path: null,
      imagem_file: null,
      imagem_preview_url: null,
      imagem_nome: null,
      imagem_tipo: null,
      imagem_tamanho: null,
      imagem_remove: true,
    });
  }

  async function save(nextStatus: "rascunho" | "enviada") {
    if (!empresaId) { toast.error("Empresa não selecionada"); return; }
    if (!head.titulo.trim()) { toast.error("Informe o título"); return; }
    if (itens.some((i) => !i.nome_item.trim())) { toast.error("Todos os itens precisam de nome"); return; }
    if (itens.some((i) => !i.quantidade_solicitada || i.quantidade_solicitada <= 0)) { toast.error("Quantidade solicitada deve ser maior que zero"); return; }

    setSaving(true);
    try {
      // Vale o id de quem abriu a janela; na falta dele, o da gravacao
      // anterior feita aqui mesmo (salvar rascunho sem fechar).
      let solicId = solicitacaoId || idSalvo;

      if (!solicId) {
        const { data: numData, error: numErr } = await supabase.rpc("proximo_numero_solicitacao_material", { _empresa_id: empresaId });
        if (numErr) throw numErr;
        const { data: created, error: createErr } = await supabase.from("solicitacoes_materiais").insert({
          empresa_id: empresaId,
          numero_solicitacao: numData as unknown as string,
          titulo: head.titulo.trim(),
          unidade_id: head.unidade_id || null,
          obra_id: head.obra_id || null,
          local_obra: head.local_obra || null,
          setor: head.setor || null,
          solicitante_id: user?.id || null,
          solicitante_nome: head.solicitante_nome || null,
          data_solicitacao: head.data_solicitacao,
          data_necessidade: head.data_necessidade || null,
          prioridade: head.prioridade,
          justificativa: head.justificativa || null,
          observacoes: head.observacoes || null,
          /* Guardado para o reenvio ir às mesmas pessoas do primeiro envio. */
          ...({ emails_destino: separarEmails(head.emails_destino).validos.join(", ") || null } as Record<string, unknown>),
          status: nextStatus,
          created_by: user?.id || null,
        }).select("id, numero_solicitacao").single();
        if (createErr) throw createErr;
        solicId = created.id;
        setIdSalvo(created.id);
        setNumeroSalvo((created as { numero_solicitacao?: string }).numero_solicitacao || null);
      } else {
        const { error: updErr } = await supabase.from("solicitacoes_materiais").update({
          titulo: head.titulo.trim(),
          unidade_id: head.unidade_id || null,
          obra_id: head.obra_id || null,
          local_obra: head.local_obra || null,
          setor: head.setor || null,
          solicitante_nome: head.solicitante_nome || null,
          data_solicitacao: head.data_solicitacao,
          data_necessidade: head.data_necessidade || null,
          prioridade: head.prioridade,
          justificativa: head.justificativa || null,
          observacoes: head.observacoes || null,
          /* Guardado para o reenvio ir às mesmas pessoas do primeiro envio. */
          ...({ emails_destino: separarEmails(head.emails_destino).validos.join(", ") || null } as Record<string, unknown>),
          status: nextStatus,
        }).eq("id", solicId);
        if (updErr) throw updErr;
        // Simplify: delete existing itens and reinsert
        await supabase.from("solicitacoes_materiais_itens").delete().eq("solicitacao_id", solicId);
      }

      const finalItems = await Promise.all(itens.map(async (i) => {
        let newPath: string | null = i.imagem_path;
        let newNome: string | null = i.imagem_nome;
        let newTipo: string | null = i.imagem_tipo;
        let newTam: number | null = i.imagem_tamanho;
        // Remoção explícita
        if (i.imagem_remove && i.imagem_path) {
          await removeItemImage(i.imagem_path);
          newPath = null; newNome = null; newTipo = null; newTam = null;
        }
        // Upload de novo arquivo (substituindo eventual antigo).
        //
        // A falha do upload NAO pode derrubar a solicitacao. Era o que
        // acontecia: o erro subia, o catch de fora abortava tudo e a pessoa
        // perdia titulo, itens, quantidades — por causa de uma foto, que e
        // opcional. Foi assim que o "Bucket not found" apagou o trabalho todo.
        let falhaFoto: string | null = null;
        if (i.imagem_file) {
          try {
            // Reaproveita o que ja foi comprimido na escolha da foto; so
            // comprime aqui se por algum motivo nao houver (fallback).
            const { blob, type, ext } = i.imagem_blob
              ? { blob: i.imagem_blob, type: i.imagem_tipo || "image/jpeg", ext: i.imagem_ext || "jpg" }
              : await compressImage(i.imagem_file);
            const path = buildItemImagePath(empresaId, solicId!, i._key, ext);
            const storedRef = await uploadItemImage(path, blob, type);
            if (i.imagem_path && i.imagem_path !== storedRef) {
              removeItemImage(i.imagem_path).catch(() => {});
            }
            newPath = storedRef;
            newNome = i.imagem_nome || i.imagem_file.name;
            newTipo = type;
            newTam = blob.size;
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            falhaFoto = /bucket not found/i.test(msg)
              ? "o espaço de armazenamento de imagens ainda não foi criado no Supabase"
              : msg;
            console.error("[solicitacao] falha ao enviar a foto do item:", e);
          }
        }
        return { i, newPath, newNome, newTipo, newTam, falhaFoto };
      }));

      const toInsert = finalItems.map(({ i, newPath, newNome, newTipo, newTam }, idx) => ({
        solicitacao_id: solicId!,
        empresa_id: empresaId,
        tipo_item: i.tipo_item,
        epi_id: i.epi_id || null,
        nome_item: i.nome_item.trim(),
        descricao: i.descricao || null,
        ca: i.ca || null,
        referencia: i.referencia || null,
        unidade_medida: i.unidade_medida,
        quantidade_solicitada: i.quantidade_solicitada,
        justificativa_item: i.justificativa_item || null,
        observacoes: i.observacoes || null,
        ordem: idx,
        imagem_path: newPath,
        imagem_nome: newNome,
        imagem_tipo: newTipo,
        imagem_tamanho: newTam,
      }));
      const { error: itErr } = await supabase.from("solicitacoes_materiais_itens").insert(toInsert);
      if (itErr) throw itErr;

      // A solicitação foi gravada; se alguma foto não subiu, avisa sem fingir
      // que deu tudo certo — o item fica sem imagem e pode ser reenviado depois.
      const fotosComFalha = finalItems.filter((x) => x.falhaFoto);
      if (fotosComFalha.length) {
        toast.warning(
          `Solicitação salva, mas ${fotosComFalha.length === 1 ? "a foto de 1 item não foi enviada" : `as fotos de ${fotosComFalha.length} itens não foram enviadas`}`,
          { description: `Motivo: ${fotosComFalha[0].falhaFoto}. O resto foi gravado normalmente.`, duration: 10000 },
        );
      } else {
        toast.success(nextStatus === "enviada" ? "Solicitação enviada ✓" : "Solicitação salva");
      }

      // Enviar email automaticamente quando a solicitação for enviada.
      // Roda de forma assíncrona (não bloqueia o fechamento do formulário), mas
      // o resultado real do envio é sempre avisado — nunca só assumido.
      if (nextStatus === "enviada") {
        (async () => {
          const { data: empData } = await supabase
            .from("empresa_config")
            .select("nome")
            .eq("id", empresaId)
            .maybeSingle();

          /*
           * O numero desta solicitacao, lido de onde ele realmente esta.
           *
           * Antes: em solicitacao ja existente lia `head.numero_solicitacao`,
           * campo que nao existe em `head` — o e-mail para compras saia com o
           * numero "—". Em solicitacao nova pedia OUTRO numero ao banco, que
           * devolve o proximo da sequencia: o e-mail anunciava um numero que
           * nao era o da solicitacao gravada.
           */
          let numero = numeroSalvo;
          if (!numero) {
            const { data: linha } = await supabase
              .from("solicitacoes_materiais").select("numero_solicitacao").eq("id", solicId!).maybeSingle();
            numero = (linha as { numero_solicitacao?: string } | null)?.numero_solicitacao || null;
          }

          const resultado = await enviarEmailSolicitacao(
            solicId!,
            numero || "—",
            head.titulo,
            empresaId,
            (empData as any)?.nome,
            head.setor,
            head.solicitante_nome,
            head.prioridade,
            head.data_necessidade,
            head.emails_destino,
          );

          if (resultado.enviado && resultado.aviso) {
            // Saiu, mas não para todo mundo: dizer "sucesso" aqui faria
            // acreditar que as outras pessoas foram avisadas.
            toast.warning(`Email enviado só para ${resultado.emailDestino}`, {
              description: resultado.aviso, duration: 12000,
            });
          } else if (resultado.enviado) {
            toast.success(`Email enviado para o setor de compras (${resultado.emailDestino})`);
          } else if (resultado.modoDebug) {
            toast.warning("Email NÃO foi enviado de verdade", {
              description: `A função de envio está em modo debug (sem chave de API configurada). Configure RESEND_API_KEY no Supabase. Destinatário: ${resultado.emailDestino}`,
              duration: 10000,
            });
          } else {
            toast.error("Falha ao enviar email para compras", { description: resultado.erro || "Falha desconhecida" });
          }
        })().catch((e) => console.error("[solicitacao] Erro ao enviar email:", e));
      }

      // Gravado no banco: o rascunho local cumpriu o papel e sai de cena.
      try { localStorage.removeItem(chaveRascunho); } catch { /* nada a fazer */ }
      setRascunhoRecuperado(false);
      setStatus(nextStatus);
      /*
       * "Salvar rascunho" nao fecha a janela.
       *
       * Fechava — e rascunho e justamente o botao de quem NAO terminou: a
       * pessoa gravava para nao perder o que ja tinha digitado e era posta
       * para fora, tendo de achar a solicitacao na lista e reabrir para
       * continuar de onde parou. Quem termina usa "Enviar solicitacao", e esse
       * continua fechando.
       */
      onSaved(nextStatus === "enviada");
    } catch (e: any) {
      toast.error("Erro ao salvar", { description: e.message });
    } finally {
      setSaving(false);
    }
  }

  const readOnly = !["rascunho", "enviada"].includes(status);

  /*
   * A lista de itens vista de dentro da escuta de colagem, logo abaixo. Sem
   * isto a escuta precisaria ser refeita a cada item adicionado ou removido, e
   * uma escuta refeita no meio de um Ctrl+V perde a colagem.
   */
  const itensRef = useRef(itens);
  useEffect(() => { itensRef.current = itens; }, [itens]);

  /*
   * Colar (Ctrl+V) a imagem em qualquer lugar do formulario.
   *
   * O caminho de sempre era: salvar o print num arquivo, clicar em Galeria,
   * achar o arquivo na pasta. Com o print ja na area de transferencia, isso e
   * trabalho a toa — quem pediu o material geralmente acabou de copiar a foto
   * do fornecedor ou um print do catalogo.
   *
   * A escuta fica no documento, e nao so na caixa da foto, porque o Ctrl+V da
   * pessoa acontece onde o cursor estiver: dentro do nome do item, num campo
   * de quantidade, ou sem foco nenhum. Como `imagemDeTransferencia` devolve
   * null quando a colagem e texto, colar texto num campo continua funcionando
   * normalmente — este trecho so age quando ha imagem de verdade.
   */
  const [itemAtivo, setItemAtivo] = useState(0);
  useEffect(() => {
    if (!open || readOnly) return;
    const aoColar = (evento: ClipboardEvent) => {
      const imagem = imagemDeTransferencia(evento.clipboardData);
      if (!imagem) return; // colagem de texto: nao e assunto nosso
      evento.preventDefault();
      // Com um item so nao ha duvida de destino. Com varios, vale o ultimo em
      // que a pessoa mexeu — que e onde ela esta olhando.
      const destino = Math.min(itemAtivo, itensRef.current.length - 1);
      void handlePickImage(Math.max(0, destino), imagem);
      toast.success(`Imagem colada no item ${Math.max(0, destino) + 1}`);
    };
    document.addEventListener("paste", aoColar);
    return () => document.removeEventListener("paste", aoColar);
  }, [open, readOnly, itemAtivo]);


  /**
   * Cutuca o navegador a redesenhar quando a janela volta ao foco.
   *
   * Abrir Camera/Galeria sobe o seletor do sistema por cima e tira a janela de
   * cena; o navegador descarta o desenho guardado e, ao voltar, precisa refazer
   * tudo. Com varias fotos esse retorno falhava e o dialogo ficava branco —
   * medido: o conteudo continua todo no lugar e nenhum erro e disparado, ou
   * seja, o que faltou foi o redesenho, nao o conteudo.
   *
   * Mexer numa propriedade visual e desfazer no quadro seguinte invalida a
   * pintura e obriga o desenho a ser refeito. E imperceptivel.
   */
  const conteudoRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const redesenhar = () => {
      const el = conteudoRef.current;
      if (!el) return;
      el.style.opacity = "0.999";
      requestAnimationFrame(() => { if (conteudoRef.current) conteudoRef.current.style.opacity = ""; });
    };
    window.addEventListener("focus", redesenhar);
    document.addEventListener("visibilitychange", redesenhar);
    return () => {
      window.removeEventListener("focus", redesenhar);
      document.removeEventListener("visibilitychange", redesenhar);
    };
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* A gaveta tinha largura de celular (768px) tambem no desktop: os campos
          ficavam empilhados numa coluna estreita e a solicitacao inteira virava
          rolagem. Em tela grande ela usa a largura que existe. */}
      {/* Era uma gaveta colada na borda direita: num monitor grande sobrava uma
          faixa morta de ~470px so do lado esquerdo, e o conteudo encostava na
          barra de rolagem da direita. Formulario longo de desktop pede janela
          centralizada — margem igual dos dois lados e largura aproveitada.
          Em telas pequenas continua ocupando tudo. */}
      <DialogContent
        ref={conteudoRef}
        /*
         * Clicar fora NAO fecha, e Esc tambem nao.
         *
         * Uma solicitacao aqui tem 23 itens preenchidos a mao. O padrao do
         * dialogo e fechar ao primeiro clique fora dele, e era o que
         * acontecia: um clique na faixa escura ao lado jogava a pessoa de
         * volta para a lista no meio da edicao. Sair daqui passa a ser sempre
         * uma decisao — "Cancelar" ou o X do canto —, nunca um escorregao de
         * ponteiro.
         */
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        className={[
        // Ocupa a tela inteira, sem faixa escura em volta: mesmo com a janela em
        // 1800px sobrava borda escura nos dois lados, e ela era justamente a
        // area que fechava o formulario sem querer.
        "p-0 gap-0 flex flex-col w-screen h-[100dvh] max-w-none rounded-none border-0",
        // Desktop: TODAS as sobreposicoes precisam do prefixo `sm:`. O
        // DialogContent base traz sm:max-w-lg, sm:grid, sm:p-6, sm:max-h-[90vh]
        // — e o tailwind-merge nao considera `max-w-[1400px]` sem prefixo como
        // substituto de `sm:max-w-lg`. Foi o que aconteceu: a janela ficou nos
        // 512px do padrao, mais estreita do que a gaveta que ela substituiu.
        "sm:flex sm:flex-col sm:p-0 sm:gap-0 sm:rounded-none sm:border-0",
        // Tela inteira tambem no computador. O teto de 1800px ainda deixava
        // faixa escura nas laterais numa tela de 1920 — e clicar ali fechava.
        "sm:w-screen sm:max-w-none",
        "sm:h-[100dvh] sm:max-h-[100dvh]",
        // A base traz `overflow-y-auto` (e `sm:overflow-y-auto`). Com o corpo
        // tambem rolando (flex-1 overflow-y-auto), ficavam DUAS areas de
        // rolagem aninhadas: o rodape era empurrado para o meio e sobrava um
        // vazio enorme embaixo dele. Quem rola e so o corpo.
        "overflow-hidden sm:overflow-hidden",
        // Centralizacao SEM transform.
        //
        // O padrao centraliza com left/top 50% + translate(-50%,-50%). Isso
        // promove o dialogo inteiro a uma camada composta, e o conteudo dela e
        // rasterizado de uma vez. Este formulario e alto (9 itens passam de
        // 4000px) e cada foto adicionada aumenta o custo dessa camada; quando a
        // rasterizacao nao cabe, o navegador pinta a camada em branco. Era
        // exatamente o sintoma: tudo DENTRO do elemento com transform sumia —
        // cabecalho, itens, rodape e ate o botao de fechar — enquanto o fundo
        // escurecido e o menu lateral, que estao fora dele, continuavam
        // normais, e nenhum erro de JavaScript era disparado.
        //
        // `inset-0 m-auto` com largura e altura definidas centraliza igual, sem
        // camada transformada.
        "sm:inset-0 sm:m-auto sm:translate-x-0 sm:translate-y-0",
        ].join(" ")}
      >
        {/*
          Todo ajuste aqui leva o prefixo `sm:` também. O DialogHeader de base
          traz `sm:p-0 sm:border-0`, e um `p-4 border-b` sem prefixo não vale
          contra eles no computador: o título saía colado na borda da tela, sem
          margem e sem a linha que separa o cabeçalho do formulário.
        */}
        {/* No celular o X tem 44 px de altura (tamanho mínimo de toque) e
            começa a 16 px do topo, mais o recorte da tela (safe-area): o
            centro dele fica em 38 px. Medido, o título ficava em 21 — o X
            parecia caído para fora do cabeçalho. 29 px de respiro em cima
            põem o centro do título nos mesmos 38. `pr-12` reserva o lugar do
            X para o título nunca passar por baixo dele. */}
        <DialogHeader className="static mx-0 mt-0 shrink-0 border-b px-5 pb-4 pr-12 pt-[calc(29px+env(safe-area-inset-top))] text-left sm:border-b sm:px-5 sm:pb-3 sm:pr-12 sm:pt-3">
          <DialogTitle>{solicitacaoId ? "Editar Solicitação" : "Nova Solicitação de Materiais"}</DialogTitle>
        </DialogHeader>

        {/* Se algo aqui dentro quebrar, o dialogo mostrava so um retangulo branco:
            o erro derrubava o conteudo e nao sobrava nem mensagem nem como sair.
            A barreira mantem o cabecalho, explica e deixa fechar ou recarregar. */}
        <NetworkErrorBoundary
          fallback={
            <div className="flex-1 overflow-y-auto p-6">
              <div className="mx-auto max-w-lg space-y-3 text-center">
                <h3 className="text-base font-semibold">Não foi possível exibir o formulário</h3>
                <p className="text-sm text-muted-foreground">
                  Ocorreu um erro nesta solicitação. O que você digitou fica guardado como rascunho
                  nesta empresa — feche e abra de novo para continuar.
                </p>
                <div className="flex justify-center gap-2 pt-1">
                  <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
                  <Button onClick={() => window.location.reload()}>Recarregar a página</Button>
                </div>
              </div>
            </div>
          }
        >
        {loading ? (
          <div className="flex-1 flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Dados gerais */}
            <Card>
              {/* Quatro colunas no computador, e nao tres: com tres, a
                  "Prioridade" sobrava sozinha na ultima linha ocupando um
                  terco dela — quanto mais larga a janela, maior o vazio ao
                  lado. Com quatro, e com o titulo esticando conforme exista ou
                  nao a "Obra / Local", as linhas fecham nos dois casos. */}
              {/* Duas colunas ja no celular: as duas datas cabem lado a lado e
                  poupam uma linha inteira de rolagem. Os campos de nome longo
                  (unidade, obra, solicitante) continuam ocupando a largura. */}
              {/* `justify-end` nos filhos alinha os CAMPOS pela base.
                  Sem isso, um rotulo que quebra em duas linhas ("Data de
                  Necessidade" numa coluna estreita de celular) empurra o campo
                  dele para baixo e ele fica desencontrado do vizinho. */}
              <CardContent className="p-4 grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 [&>*]:min-w-0 [&>div]:flex [&>div]:flex-col [&>div]:justify-end [&>div]:gap-1.5">
                {rascunhoRecuperado && (
                  <div className="sm:col-span-3 flex flex-wrap items-center gap-2 rounded border border-sky-300 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                    <span>
                      Recuperamos o que você tinha preenchido antes de sair. A foto do item
                      precisa ser escolhida de novo.
                    </span>
                    <Button
                      type="button" size="sm" variant="ghost" className="h-7 text-xs ml-auto"
                      onClick={() => {
                        try { localStorage.removeItem(chaveRascunho); } catch { /* nada a fazer */ }
                        setHead({ ...emptyHead(), solicitante_nome: nomeDoSolicitante(nomePerfil, userEmail) });
                        setItens([emptyItem()]);
                        setRascunhoRecuperado(false);
                      }}
                    >
                      Começar do zero
                    </Button>
                  </div>
                )}

                <div className={`col-span-2 ${obras.length > 0 ? "lg:col-span-2" : "lg:col-span-3"}`}>
                  <Label>Título *</Label>
                  <Input value={head.titulo} onChange={(e) => setHead({ ...head, titulo: e.target.value })} disabled={readOnly} placeholder="Ex: Reposição EPIs frente de serviço" />
                </div>
                {/* Unidade / filial: vem de Empresas / Unidades. Antes o unico
                    seletor era o de `obras`, tabela vazia nesta empresa — a
                    lista so oferecia "— Nenhuma —" com tres filiais
                    cadastradas ao lado. */}
                <div className="col-span-2 lg:col-span-1">
                  <Label>Unidade / Filial</Label>
                  <Select value={head.unidade_id || "__none"}
                    onValueChange={(v) => setHead({ ...head, unidade_id: v === "__none" ? "" : v })}
                    disabled={readOnly}>
                    <SelectTrigger>
                      <SelectValue placeholder={unidades.length ? "Selecione…" : "Nenhuma unidade cadastrada"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">— Matriz —</SelectItem>
                      {unidades.map((u) => <SelectItem key={u.id} value={u.id}>{u.nome}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {/* Obras so aparece quando ha obra cadastrada: seletor com uma
                    opcao unica "— Nenhuma —" e campo que nunca pode ser usado. */}
                {obras.length > 0 && (
                  <div className="col-span-2 lg:col-span-1">
                    <Label>Obra / Local (cadastrado)</Label>
                    <Select value={head.obra_id || "__none"} onValueChange={(v) => setHead({ ...head, obra_id: v === "__none" ? "" : v })} disabled={readOnly}>
                      <SelectTrigger><SelectValue placeholder="Selecione..." /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">— Nenhuma —</SelectItem>
                        {obras.map((o) => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {/* Quem pede e quando: o sistema já sabe. Eram dois campos
                    abertos no meio do formulário, pedindo uma informação que
                    ninguém precisa digitar. Viram uma linha de leitura; para
                    pedir em nome de outra pessoa ou corrigir a data, os campos
                    continuam em "Mais informações". */}
                {/* <p>, e não <div>: a grade empilha e alinha pela base todo
                    <div> filho dela, e esta linha precisa ficar deitada. */}
                <p className="col-span-2 flex flex-wrap items-center gap-x-5 gap-y-1 self-end pb-2.5 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <UserRound className="h-4 w-4" />
                    Solicitado por <b className="font-medium text-foreground">{head.solicitante_nome || "—"}</b>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-4 w-4" />
                    em <b className="font-medium text-foreground">{dataBrasileira(head.data_solicitacao) || "—"}</b>
                  </span>
                </p>
                <div>
                  <Label>Data de Necessidade</Label>
                  <Input type="date" value={head.data_necessidade} onChange={(e) => setHead({ ...head, data_necessidade: e.target.value })} disabled={readOnly} />
                </div>
                <div className="lg:col-span-1">
                  <Label>Prioridade</Label>
                  <Select value={head.prioridade} onValueChange={(v: any) => setHead({ ...head, prioridade: v })} disabled={readOnly}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="baixa">Baixa</SelectItem>
                      <SelectItem value="normal">Normal</SelectItem>
                      <SelectItem value="alta">Alta</SelectItem>
                      <SelectItem value="urgente">Urgente</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {/* Local, setor, justificativa e observacoes sao opcionais e
                    raramente preenchidos, mas ocupavam metade da altura do
                    cabecalho — as duas caixas de texto ainda por cima paravam em
                    2/3 da largura, deixando uma coluna vazia ao lado. Ficam
                    recolhidos ate serem pedidos. O resumo diz o que ja tem
                    conteudo, para nada ficar escondido sem aviso. */}
<div className="col-span-2 lg:col-span-4 rounded-lg border bg-muted/30">
                  <button
                    type="button"
                    onClick={() => setDetalhesAbertos((v) => !v)}
                    aria-expanded={detalhesAbertos}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${detalhesAbertos ? "rotate-180" : ""}`} />
                    <span className="whitespace-nowrap">Mais informações</span>
                    {/* No celular a lista inteira não cabe: fica só o essencial. */}
                    <span className="truncate font-normal text-muted-foreground sm:hidden">
                      {preenchidos.length > 0 ? `· ${preenchidos.length} preenchido${preenchidos.length > 1 ? "s" : ""}` : "(opcional)"}
                    </span>
                    <span className="hidden truncate font-normal text-muted-foreground sm:inline">
                      {preenchidos.length > 0
                        ? `— ${preenchidos.join(", ")} preenchido${preenchidos.length > 1 ? "s" : ""}`
                        : "(opcional) — solicitante, local, setor, justificativa, observações"}
                    </span>
                  </button>
                  {detalhesAbertos && (
                  <div className="grid grid-cols-1 gap-3 border-t px-3 pb-3 pt-3 sm:grid-cols-2">
                    <div>
                      <Label>Solicitante</Label>
                      <Input value={head.solicitante_nome} onChange={(e) => setHead({ ...head, solicitante_nome: e.target.value })} disabled={readOnly} />
                    </div>
                    <div>
                      <Label>Data da Solicitação</Label>
                      <Input type="date" value={head.data_solicitacao} onChange={(e) => setHead({ ...head, data_solicitacao: e.target.value })} disabled={readOnly} />
                    </div>
                    <div>
                      <Label>Local (texto livre)</Label>
                      <Input value={head.local_obra} onChange={(e) => setHead({ ...head, local_obra: e.target.value })} disabled={readOnly} placeholder="Ex: Obra Rua X - Bloco B" />
                    </div>
                    <div>
                      <Label>Setor</Label>
                      <Input value={head.setor} onChange={(e) => setHead({ ...head, setor: e.target.value })} disabled={readOnly} />
                    </div>
                    <div className="sm:col-span-2">
                      <Label>Justificativa</Label>
                      <Textarea rows={2} value={head.justificativa} onChange={(e) => setHead({ ...head, justificativa: e.target.value })} disabled={readOnly} />
                    </div>
                    <div className="sm:col-span-2">
                      <Label>Observações</Label>
                      <Textarea rows={2} value={head.observacoes} onChange={(e) => setHead({ ...head, observacoes: e.target.value })} disabled={readOnly} />
                    </div>
                  </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Itens */}
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Itens solicitados ({itens.length})</h3>
              {!readOnly && (
                <Button size="sm" variant="outline" onClick={addItem} className="gap-1"><Plus className="w-4 h-4" /> Adicionar item</Button>
              )}
            </div>

            {itens.map((it, idx) => (
              /*
               * `content-visibility: auto` faz o navegador NAO desenhar o item
               * enquanto ele esta fora da area visivel.
               *
               * A tela apagava ao clicar em Camera/Galeria com tres fotos ou
               * mais. Medido: o DOM continua inteiro, nenhum filho some e
               * nenhum erro e disparado — ou seja, nao e o React removendo
               * nada, e o navegador que nao consegue redesenhar. Quando o
               * seletor de arquivos do Windows sobe, a janela sai de cena e o
               * desenho guardado e descartado; ao voltar, tudo precisa ser
               * refeito de uma vez, e com varias fotos grandes esse redesenho
               * nao cabe.
               *
               * Desenhando so o que esta na tela, o custo do retorno passa a
               * ser o de um ou dois itens, nao o da solicitacao inteira.
               * `contain-intrinsic-size` reserva a altura aproximada para a
               * barra de rolagem nao pular.
               */
              /* `onFocusCapture` e `onPointerDown` marcam em qual item a
                 pessoa esta mexendo: e para la que vai a imagem colada quando
                 a solicitacao tem mais de um item. */
              <Card
                key={idx}
                data-item-indice={idx}
                onFocusCapture={() => setItemAtivo(idx)}
                onPointerDown={() => setItemAtivo(idx)}
                className="[content-visibility:auto] [contain-intrinsic-size:auto_420px]"
              >
                <CardContent className="p-3 space-y-3">
                  {/* Cabecalho do item primeiro: antes a caixa da foto vinha
                      acima de tudo, ocupando a largura inteira, e o "Item #1"
                      aparecia depois dela — a foto e o acessorio, o item e o
                      assunto. */}
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-sm font-semibold">Item {idx + 1}</span>
                    {!readOnly && itens.length > 1 && (
                      <Button size="sm" variant="ghost" className="text-destructive h-8" onClick={() => removeItem(idx)}>
                        <Trash2 className="w-4 h-4 mr-1" /> Remover
                      </Button>
                    )}
                  </div>

                  {/* No desktop a foto vai para uma coluna estreita a direita e
                      os campos ficam com a largura toda. No celular ela volta
                      para cima, que e o fluxo de quem esta em campo com a
                      camera na mao. */}
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_260px]">
                    <div className="order-last lg:order-first min-w-0 space-y-2">
                  {/*
                      Grade de 12 colunas com linhas que FECHAM sempre.

                      Antes eram 6 colunas num fluxo unico, e a conta nao
                      fechava: Qtd(1) + Justificativa(3) + Observacoes(3) da 7,
                      entao "Observacoes" caia sozinha na linha seguinte
                      ocupando metade dela. Medido numa tela de 1920: 538 px
                      mortos ao lado do campo, enquanto o proprio campo era
                      pequeno demais para o texto que recebe ("Tamanho: 60x40cm
                      / Material: ACM 3mm..." saia cortado).

                      Agora sao tres linhas fixas, e cada uma soma 12:
                      · busca de EPI (so quando o tipo e EPI) ocupa a linha
                        inteira — e um atalho de preenchimento, nao um campo do
                        item;
                      · Tipo 2 + Nome 6 + Referencia 2 + Unidade 1 + Qtd 1;
                      · Justificativa 6 + Observacoes 6.

                      Os dois campos de texto passam a ter a metade da largura
                      cada, em vez de um pela metade e o outro sozinho.
                  */}
                  <div className="grid grid-cols-6 md:grid-cols-12 gap-2 items-start">
                    {/* Linha de identificação do EPI: onde se procura no
                        cadastro e onde se digita o CA. O CA estava junto com a
                        "Referência", e são coisas diferentes — só o CA se
                        consulta no consultaca.com, e só EPI tem CA. A linha
                        aparece para EPI e, fora disso, apenas se já houver um
                        CA gravado, para o valor nunca sumir de vista. */}
                    {it.tipo_item === "EPI" && (
                      <div className="col-span-6 md:col-span-8">
                        <Label className="text-xs">Buscar do cadastro de EPIs</Label>
                        <Select value={it.epi_id || "__manual"} onValueChange={(v) => v === "__manual" ? updateItem(idx, { epi_id: null }) : pickEpi(idx, v)} disabled={readOnly}>
                          <SelectTrigger><SelectValue placeholder="Selecione um EPI..." /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__manual">— Digitar manualmente —</SelectItem>
                            {epis.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}{e.ca ? ` — CA ${e.ca}` : ""}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {(it.tipo_item === "EPI" || it.ca) && (
                      <div className={`col-span-6 ${it.tipo_item === "EPI" ? "md:col-span-4" : "md:col-span-12"}`}>
                        <Label className="text-xs">CA (Certificado de Aprovação)</Label>
                        <div className="relative">
                          <Input
                            value={it.ca}
                            // Só dígitos: é o que o certificado é, e é o que a
                            // consulta usa. Antes vinha "CA: 5745", "C.A 38753",
                            // "CA nº 12.598" — cada um de um jeito.
                            onChange={(e) => updateItem(idx, { ca: e.target.value.replace(/\D/g, "").slice(0, 7) })}
                            onBlur={() => !readOnly && consultarCa(idx)}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); consultarCa(idx); } }}
                            disabled={readOnly}
                            inputMode="numeric"
                            placeholder="Ex: 19578 — traz nome, descrição e foto"
                            className="pr-8"
                          />
                          {!readOnly && (
                            <button
                              type="button"
                              aria-label="Consultar CA"
                              title="Consultar o CA e trazer nome, descrição e foto"
                              onClick={() => consultarCa(idx)}
                              className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                              {consultandoCa[idx]
                                ? <Loader2 className="h-4 w-4 animate-spin" />
                                : <Search className="h-4 w-4" />}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="col-span-6 md:col-span-2">
                      <Label className="text-xs">Tipo</Label>
                      <Select value={it.tipo_item} onValueChange={(v) => updateItem(idx, { tipo_item: v, epi_id: v === "EPI" ? it.epi_id : null })} disabled={readOnly}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="EPI">EPI</SelectItem>
                          <SelectItem value="EPC">EPC</SelectItem>
                          <SelectItem value="Material de Segurança">Material de Segurança</SelectItem>
                          <SelectItem value="Ferramenta">Ferramenta</SelectItem>
                          <SelectItem value="Outro">Outro</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="col-span-6 md:col-span-5">
                      <Label className="text-xs">Nome do item *</Label>
                      <Input data-campo="nome-item" value={it.nome_item} onChange={(e) => updateItem(idx, { nome_item: e.target.value })} disabled={readOnly} />
                    </div>
                    <div className="col-span-2 md:col-span-2">
                      <Label className="text-xs">Referência</Label>
                      <Input
                        value={it.referencia}
                        onChange={(e) => updateItem(idx, { referencia: e.target.value })}
                        disabled={readOnly}
                        placeholder="Modelo / código"
                      />
                    </div>
                    <div className="col-span-2 md:col-span-1">
                      <Label className="text-xs">Unidade</Label>
                      <Select value={it.unidade_medida} onValueChange={(v) => updateItem(idx, { unidade_medida: v })} disabled={readOnly}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {["un", "par", "caixa", "metro", "kit", "kg", "litro"].map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="col-span-2 md:col-span-2">
                      <Label className="text-xs whitespace-nowrap">Qtd *</Label>
                      <Input type="number" min={0} step={1} value={it.quantidade_solicitada} onChange={(e) => updateItem(idx, { quantidade_solicitada: Number(e.target.value) })} disabled={readOnly} />
                    </div>
                    {/*
                        Caixas de tres linhas, e nao campos de uma linha so.
                        "Observacoes" recebe descricao de material inteira
                        ("Tamanho: 60x40cm / Material: ACM 3mm (ABNT NBR 16179),
                        com pelicula refletiva...") e numa linha unica o texto
                        sumia para fora do campo. De quebra, a altura que sobrava
                        embaixo dos campos passa a ser usada por eles.
                    */}
                    {/* Justificativa e observação do item: recolhidas até
                        serem pedidas. Eram duas caixas de texto vazias em
                        todo item — com dez itens, vinte caixas que quase
                        ninguém preenche. Com conteúdo, aparecem sempre. */}
                    {notasVisiveis(idx, it) ? (
                      <>
                        <div className="col-span-6 md:col-span-6">
                          <Label className="text-xs">Justificativa do item</Label>
                          <TextoQueCresce value={it.justificativa_item} onChange={(v) => updateItem(idx, { justificativa_item: v })} disabled={readOnly} />
                        </div>
                        <div className="col-span-6 md:col-span-6">
                          <Label className="text-xs">Observações</Label>
                          <TextoQueCresce value={it.observacoes} onChange={(v) => updateItem(idx, { observacoes: v })} disabled={readOnly} />
                        </div>
                      </>
                    ) : !readOnly && (
                      <div className="col-span-6 md:col-span-12">
                        <button
                          type="button"
                          onClick={() => setNotasAbertas((s) => new Set(s).add(idx))}
                          className="inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Plus className="h-3.5 w-3.5" /> Justificativa ou observação
                        </button>
                      </div>
                    )}
                  </div>
                    </div>

                    <div className="order-first lg:order-last min-w-0">
                      <ItemImageField item={it} idx={idx} readOnly={readOnly} onPick={handlePickImage} onClear={handleClearImage} />
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}

            {/* Para quem vai. Morava no Cadastro Mestre, longe de quem pede, e
                toda solicitação ia para a mesma lista. Quem recebe é decisão
                de cada pedido: EPI vai para compras e segurança, ferramenta
                para compras e manutenção, urgente também para o gerente. */}
            <Card>
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Label htmlFor="emails-destino" className="text-sm font-semibold">Enviar para</Label>
                  {!readOnly && padraoDestino.length > 0 && !destinoEhPadrao && (
                    <button
                      type="button"
                      onClick={() => setHead({ ...head, emails_destino: padraoDestino.join(", ") })}
                      className="text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Voltar à lista padrão
                    </button>
                  )}
                </div>
                <Textarea
                  id="emails-destino"
                  rows={2}
                  value={head.emails_destino}
                  onChange={(e) => setHead({ ...head, emails_destino: e.target.value })}
                  disabled={readOnly}
                  placeholder="compras@empresa.com, seguranca@empresa.com"
                />
                <p className="text-xs text-muted-foreground">
                  {destino.validos.length > 0
                    ? `${destino.validos.length} ${destino.validos.length === 1 ? "pessoa recebe" : "pessoas recebem"} o e-mail com o PDF e o link de aprovação`
                    : padraoDestino.length > 0
                      ? `Vazio: vai para a lista padrão (${padraoDestino.join(", ")})`
                      : "Nenhum destinatário. Separe por vírgula ou um por linha."}
                  {destinoEhPadrao && destino.validos.length > 0 && " — é a lista padrão."}
                  {destino.invalidos.length > 0 && (
                    <span className="text-destructive"> · sem formato de e-mail, não será enviado: {destino.invalidos.join(", ")}</span>
                  )}
                </p>
              </CardContent>
            </Card>
          </div>
        )}
        </NetworkErrorBoundary>

        {/* No celular os tres botoes ficavam empilhados e comiam ~230 px fixos
            da tela — quase um quarto da altura util, o tempo todo. Em duas
            colunas viram duas linhas, com o botao principal ocupando a de
            baixo inteira. No computador continuam em fila a direita. */}
        <div className="border-t p-3 grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:justify-end bg-background">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}
            className={readOnly ? "col-span-2 sm:col-auto" : ""}>Cancelar</Button>
          {!readOnly && (
            <>
              <Button variant="secondary" onClick={() => save("rascunho")} disabled={saving} className="gap-2">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar rascunho
              </Button>
              <Button onClick={() => save("enviada")} disabled={saving} className="col-span-2 gap-2 sm:col-auto">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Enviar solicitação
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Caixa de texto que tem a altura do proprio conteudo.
 *
 * Com altura fixa de tres linhas sobrava branco em quase todo item — a maioria
 * das observacoes cabe em uma linha — e mesmo assim um texto longo continuava
 * escondido atras da barra de rolagem interna. As duas coisas saem da mesma
 * causa: uma altura escolhida no codigo nunca serve para o que a pessoa
 * escreveu.
 *
 * `content-visibility: auto` no cartao do item faz o navegador NAO desenhar o
 * que esta fora da tela, e ali `scrollHeight` volta 0. Aplicar esse 0 achataria
 * o campo; por isso a medida so vale quando ha altura de verdade, e e refeita
 * quando o item aparece.
 */
function TextoQueCresce({ value, onChange, disabled, id }: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  id?: string;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  const ajustar = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
  };

  useEffect(ajustar, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) ajustar(); });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <Textarea
      id={id}
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      // `overflow-hidden`: quem cresce e o campo, entao barra de rolagem
      // interna so esconderia texto. `min-h` deixa o campo vazio do tamanho de
      // um campo comum, para a linha nao ficar irregular.
      className="min-h-[38px] resize-y overflow-hidden"
    />
  );
}

function ItemImageField({ item, idx, readOnly, onPick, onClear }: {
  item: ItemForm;
  idx: number;
  readOnly: boolean;
  onPick: (idx: number, file: File | null) => void;
  onClear: (idx: number) => void;
}) {
  const hasImage = !!((item.imagem_preview_url || item.imagem_path) && !item.imagem_remove);
  const inputId = `img-file-${item._key}`;
  const cameraId = `img-cam-${item._key}`;

  /**
   * So mantem a foto na tela enquanto ela esta por perto da area visivel.
   *
   * Cada foto exibida e uma imagem que o navegador precisa manter decodificada
   * e redesenhar. Com tres fotos ou mais, ao abrir Camera/Galeria a janela sai
   * de cena, o desenho guardado e descartado e o retorno exige refazer tudo de
   * uma vez — foi ai que a tela apagou. Medido no proprio formulario: o DOM
   * continua inteiro e nenhum erro e disparado, ou seja, o que falta e
   * capacidade de redesenho, nao codigo.
   *
   * Fora da area visivel entra uma caixa do mesmo tamanho: a rolagem nao muda
   * de comportamento e a foto volta assim que chega perto.
   */
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [porPerto, setPorPerto] = useState(true);
  const [arrastando, setArrastando] = useState(false);
  useEffect(() => {
    const alvo = caixaRef.current;
    if (!alvo || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entradas) => setPorPerto(entradas.some((e) => e.isIntersecting)),
      { rootMargin: "300px 0px" },
    );
    obs.observe(alvo);
    return () => obs.disconnect();
  }, []);


  /*
   * Arrastar a imagem de outra janela e soltar aqui.
   *
   * `dropEffect = "copy"` troca o cursor para o de copia enquanto a imagem
   * esta sobre a caixa — sem isso o navegador mostra o de "proibido" e a
   * pessoa solta em outro lugar achando que nao da. `preventDefault` no
   * arrastar e obrigatorio: sem ele o navegador ABRE o arquivo solto numa aba
   * nova e o formulario preenchido some.
   */
  const aoArrastar = (e: React.DragEvent) => {
    if (readOnly) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setArrastando(true);
  };
  const aoSoltar = (e: React.DragEvent) => {
    if (readOnly) return;
    e.preventDefault();
    setArrastando(false);
    const imagem = imagemDeTransferencia(e.dataTransfer);
    if (!imagem) { toast.error("Arraste um arquivo de imagem."); return; }
    onPick(idx, imagem);
  };

  return (
    <div
      ref={caixaRef}
      onDragOver={aoArrastar}
      onDragEnter={aoArrastar}
      onDragLeave={() => setArrastando(false)}
      onDrop={aoSoltar}
      /*
        `h-full flex flex-col`: a caixa passa a OCUPAR a altura da celula em vez
        de IMPOR a dela. Medido antes: em todos os itens era a foto que mandava
        na altura do cartao (179 px contra 134 dos campos), e sobravam de 20 a
        58 px abaixo dos campos — alturas fixas em px escolhidas no codigo, que
        nunca coincidem com o conteudo real.
      */
      className={`flex h-full flex-col gap-2 rounded-md border bg-muted/30 p-3 transition-colors ${
        arrastando ? "border-primary border-2 bg-primary/5" : hasImage ? "" : "border-dashed"
      }`}
      data-solmat-image-block="true"
    >
      <input id={inputId} type="file" accept="image/*" className="sr-only"
        onChange={(e) => { onPick(idx, e.target.files?.[0] || null); e.currentTarget.value = ""; }} />
      <input id={cameraId} type="file" accept="image/*" capture="environment" className="sr-only"
        onChange={(e) => { onPick(idx, e.target.files?.[0] || null); e.currentTarget.value = ""; }} />

      {/* Rotulo e nome do arquivo na MESMA linha: separados, gastavam duas
          linhas da caixa sem nenhuma delas estar cheia. O botao "Remover foto"
          que ficava aqui saiu porque dizia o mesmo que o X sobre a miniatura. */}
      <div className="flex items-baseline justify-between gap-2">
        <Label className="shrink-0 text-xs font-semibold">
          Foto do material <span className="font-normal text-muted-foreground">(opcional)</span>
        </Label>
        {/* Nesta coluna estreita o nome do arquivo saia cortado ("6686-C…") e
            nao dizia nada. Com foto vale o tamanho, que e curto e cabe; sem
            foto, o limite, que e a informacao util antes de escolher. */}
        <span className="shrink-0 text-[10px] text-muted-foreground" title={item.imagem_nome || undefined}>
          {hasImage
            ? (item.imagem_tamanho ? `${(item.imagem_tamanho / 1024).toFixed(0)} KB` : "")
            : "Até 20 MB."}
        </span>
      </div>

      {/*
          Com foto, a miniatura fica AO LADO dos botoes, nao acima deles.
          Empilhada ela deixava a caixa com 265 px contra 176 px dos campos —
          142 px vazios embaixo de cada item que tem foto, e numa solicitacao de
          23 itens isso e rolagem pura. Lado a lado, a coluna da foto passa a
          ter a altura dos campos.
      */}
      {/* `flex-1` e `items-stretch`: com foto, a miniatura ocupa o que sobrar
          da altura em vez de ficar num tamanho fixo — quando o item tem texto
          longo, ela cresce junto no lugar de deixar branco. */}
      <div className={`min-h-0 flex-1 ${hasImage ? "flex items-stretch gap-2" : "flex flex-col gap-2"}`}>
      {hasImage ? (
        <div className="relative min-h-[64px] w-[104px] shrink-0 overflow-hidden rounded-md border bg-background">
          {item.imagem_preview_url && porPerto ? (
            <img
              src={item.imagem_preview_url}
              alt={item.imagem_nome || "Imagem do material"}
              /* Foto de item fora da tela nao precisa estar decodificada na
                 memoria, e decodificar fora do fluxo principal evita travar o
                 formulario no momento em que a foto entra. */
              loading="lazy"
              decoding="async"
              /*
                Posicionada em cima da moldura, e nao dentro do fluxo dela.
                Com `h-full` num pai de altura automatica, `100%` resolve para
                "automatico" e a IMAGEM passa a ditar a altura pela propria
                proporcao: uma placa 3x4 em 104 px de largura exigia 138 px de
                altura e voltava a esticar a caixa. Fora do fluxo, quem decide a
                altura e a linha — e a imagem se ajusta ao que sobrar.
              */
              className="absolute inset-0 h-full w-full object-contain"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-1 text-center text-[11px] text-muted-foreground">
              {item.imagem_preview_url ? "" : "Imagem anexada"}
            </div>
          )}
          {hasImage && !readOnly && (
            <button
              type="button"
              aria-label="Remover imagem do material"
              className="absolute right-1 top-1 rounded-full bg-destructive p-1 text-destructive-foreground"
              onClick={() => onClear(idx)}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ) : (
        /*
          Sem foto a caixa fica RASA de proposito.
          Antes havia uma moldura tracejada alta (icone grande + "Sem foto" +
          dica) dentro da caixa que ja e tracejada — e ela sozinha deixava a
          coluna da foto com 296 px contra 136 px dos campos: 173 px vazios
          embaixo de cada item. Numa solicitacao de 23 itens isso e mais de
          4.000 px de rolagem sem nada dentro.

          A area de soltar nao se perdeu: quem recebe o arrastar sempre foi a
          caixa inteira, nao aquela moldura.
        */
        <div className="hidden text-[11px] leading-tight text-muted-foreground sm:block">
          {readOnly ? "Sem foto." : (
            <>
              Cole com <kbd className="rounded border bg-muted px-1 font-sans">Ctrl</kbd>+
              <kbd className="rounded border bg-muted px-1 font-sans">V</kbd>, arraste a imagem aqui
              ou use os botões abaixo.
            </>
          )}
        </div>
      )}

      {!readOnly && (
        // Com foto os botoes ficam empilhados na coluna estreita ao lado dela;
        // sem foto, lado a lado ocupando a caixa inteira.
        <div className={`grid gap-2 ${hasImage ? "flex-1 content-start" : "grid-cols-2"}`}>
          <Label
            htmlFor={cameraId}
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground sm:min-h-[36px] sm:py-1"
          >
            <Camera className="w-4 h-4" /> Câmera
          </Label>
          <Label
            htmlFor={inputId}
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground sm:min-h-[36px] sm:py-1"
          >
            <ImageIcon className="w-4 h-4" /> Galeria
          </Label>
        </div>
      )}

      </div>
    </div>
  );
}
