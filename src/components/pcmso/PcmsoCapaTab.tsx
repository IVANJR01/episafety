import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Save, Loader2, Link2, Stethoscope, CalendarRange, Building2, UserPlus, Sparkles, UserCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { PgrStatus, PGR_STATUS_LABEL } from "@/lib/pgrTypes";
import PcmsoProfissionalModal from "./PcmsoProfissionalModal";
import { buscarProfissionalPorCrm } from "@/lib/consultaCrm";
import {
  acharMesmoRegistro,
  ehFonoaudiologo,
  padronizarNome,
  rotuloProfissional,
  textoRegistro,
  unicosPorRegistro,
  ROTULO_ATRIBUICAO,
  type Atribuicao,
} from "@/lib/profissionalSaude";

interface PcmsoCapaTabProps {
  pcmso: any;
}

export default function PcmsoCapaTab({ pcmso }: PcmsoCapaTabProps) {
  const [searchParams] = useSearchParams();
  const { empresaId, empresaScopeIds } = useAuth();
  const perms = usePermissions("pgr");
  const queryClient = useQueryClient();

  const alvoEmpresaId = pcmso?.empresa_id || searchParams.get("empresa_id") || empresaId;

  const [pgrBaseId, setPgrBaseId] = useState(pcmso.pgr_base_id || "");
  const [medicoId, setMedicoId] = useState(pcmso.medico_coordenador_id || "");
  const [medicoNome, setMedicoNome] = useState(pcmso.medico_nome || "");
  const [medicoCrm, setMedicoCrm] = useState(pcmso.medico_crm || "");
  const [medicoUf, setMedicoUf] = useState(pcmso.medico_uf || "CE");
  const [modoManualMedico, setModoManualMedico] = useState(!pcmso.medico_coordenador_id && !!pcmso.medico_nome);

  const [dataInicio, setDataInicio] = useState(pcmso.data_vigencia_inicio || "");
  const [dataFim, setDataFim] = useState(pcmso.data_vigencia_fim || "");
  const [modalProfissionalAberto, setModalProfissionalAberto] = useState(false);

  // Busca dados da empresa para conferência
  const { data: dadosEmpresa } = useQuery({
    queryKey: ["empresa-info-pcmso", alvoEmpresaId],
    queryFn: async () => {
      const { data } = await (supabase.from as any)("empresa_config")
        .select("nome, cnpj, cnae_principal, grau_risco, telefone, email, endereco, logradouro, numero, bairro, cidade, uf, cep")
        .eq("id", alvoEmpresaId)
        .maybeSingle();
      return data;
    },
    enabled: !!alvoEmpresaId,
  });

  const { data: pgrs = [], isLoading: loadPgrs } = useQuery({
    queryKey: ["pgr-lista-base", alvoEmpresaId, empresaScopeIds?.join(",")],
    queryFn: async () => {
      let q = (supabase.from as any)("pgr_documentos")
        .select("id, versao, status, data_vigencia_inicio, data_vigencia_fim, empresa_id");

      if (alvoEmpresaId) {
        q = q.eq("empresa_id", alvoEmpresaId);
      }

      const { data, error } = await q.order("versao", { ascending: false });

      if (error) {
        console.error("Erro ao carregar PGRs:", error);
        return [];
      }
      return ((data || []) as any[]).filter(
        (p) => p.status !== "arquivado" && p.status !== "substituido",
      );
    },
    enabled: true,
  });

  const { data: medicos = [], isLoading: loadMedicos, refetch: refetchMedicos } = useQuery({
    queryKey: ["medicos-trabalho-lista", alvoEmpresaId],
    queryFn: async () => {
      let q = (supabase.from as any)("aso_medicos")
        .select("id, nome, crm, uf_crm, responsavel_pcmso, empresa_id, ativo, created_at")
        .eq("ativo", true);

      if (alvoEmpresaId) {
        q = q.or(`empresa_id.eq.${alvoEmpresaId},empresa_id.is.null`);
      }

      let { data, error } = await q.order("nome");

      if (!data || data.length === 0) {
        const fb = await (supabase.from as any)("aso_medicos")
          .select("id, nome, crm, uf_crm, responsavel_pcmso, empresa_id, ativo, created_at")
          .eq("ativo", true)
          .order("nome");
        if (fb.data && fb.data.length > 0) {
          data = fb.data;
        }
      }

      if (error && (!data || data.length === 0)) {
        return [];
      }
      return (data || []).map((m: any) => ({
        ...m,
        uf: m.uf_crm || "",
      }));
    },
    enabled: true,
  });

  // Cada profissional uma vez só (mesmo conselho + número + UF = mesma pessoa).
  // O coordenador já escolhido é o cadastro que fica visível no grupo.
  const medicosUnicos = unicosPorRegistro(medicos as any[], [medicoId]);

  // Atribuições deste PCMSO (examinador, exames clínicos, fono, outro).
  // O coordenador não é gravado aqui: vem de medico_coordenador_id.
  const { data: atribuicoesInfo, refetch: refetchAtribuicoes } = useQuery({
    queryKey: ["pcmso-profissionais", pcmso.id],
    queryFn: async () => {
      const { data, error } = await (supabase.from as any)("pcmso_profissionais")
        .select("id, profissional_id, atribuicao")
        .eq("pcmso_id", pcmso.id);
      // Erro = tabela ainda não criada no banco: a tela avisa e não grava.
      if (error) return { disponivel: false, linhas: [] as any[] };
      return { disponivel: true, linhas: (data || []) as any[] };
    },
    enabled: !!pcmso.id,
  });
  const atribuicoesDisponiveis = atribuicoesInfo?.disponivel ?? false;
  const atribuicoesLinhas = atribuicoesInfo?.linhas ?? [];

  /** Atribuições do profissional, considerando cadastros repetidos do mesmo registro. */
  const atribuicoesDe = (m: any): Atribuicao[] => {
    const mesmos = new Set(
      (medicos as any[]).filter((x) => textoRegistro(x) === textoRegistro(m)).map((x) => x.id),
    );
    const lista: Atribuicao[] = [];
    if (medicoId && mesmos.has(medicoId)) lista.push("coordenador");
    for (const a of atribuicoesLinhas) {
      if (mesmos.has(a.profissional_id) && !lista.includes(a.atribuicao)) lista.push(a.atribuicao);
    }
    return lista;
  };

  const alternarAtribuicao = async (m: any, atr: Atribuicao) => {
    if (!atribuicoesDisponiveis) return;
    const mesmos = new Set(
      (medicos as any[]).filter((x) => textoRegistro(x) === textoRegistro(m)).map((x) => x.id),
    );
    const existentes = atribuicoesLinhas.filter((a) => mesmos.has(a.profissional_id) && a.atribuicao === atr);
    const resp = existentes.length
      ? await (supabase.from as any)("pcmso_profissionais").delete().in("id", existentes.map((a) => a.id))
      : await (supabase.from as any)("pcmso_profissionais").insert({
          empresa_id: pcmso.empresa_id || alvoEmpresaId,
          pcmso_id: pcmso.id,
          profissional_id: m.id,
          atribuicao: atr,
        });
    if (resp.error) {
      toast.error("Não foi possível alterar a atribuição: " + resp.error.message);
      return;
    }
    refetchAtribuicoes();
  };

  const updateMutation = useMutation({
    mutationFn: async (dados: any) => {
      const { error } = await supabase
        .from("pcmso_documentos")
        .update(dados)
        .eq("id", pcmso.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pcmso-detalhe", pcmso.id] });
      toast.success("Dados do PCMSO atualizados!");
    },
    onError: (err: any) => {
      toast.error(`Erro ao salvar: ${err.message}`);
    },
  });

  // Auto-selecionar PGR
  useEffect(() => {
    if ((!pgrBaseId || pgrBaseId === "none" || !pcmso.pgr_base_id) && pgrs.length > 0) {
      const primeiro = pgrs[0];
      setPgrBaseId(primeiro.id);
      const ini = dataInicio || primeiro.data_vigencia_inicio || null;
      const fim = dataFim || primeiro.data_vigencia_fim || null;
      if (!dataInicio && primeiro.data_vigencia_inicio) setDataInicio(primeiro.data_vigencia_inicio);
      if (!dataFim && primeiro.data_vigencia_fim) setDataFim(primeiro.data_vigencia_fim);

      if (!pcmso.pgr_base_id) {
        updateMutation.mutate({
          pgr_base_id: primeiro.id,
          data_vigencia_inicio: ini,
          data_vigencia_fim: fim,
        });
      }
    }
  }, [pgrs, pcmso.pgr_base_id]);

  // Se já tiver médico nos dados do PCMSO, preenche
  useEffect(() => {
    if (pcmso.medico_nome && !medicoNome) setMedicoNome(pcmso.medico_nome);
    if (pcmso.medico_crm && !medicoCrm) setMedicoCrm(pcmso.medico_crm);
    if (pcmso.medico_uf && !medicoUf) setMedicoUf(pcmso.medico_uf);
  }, [pcmso]);

  const handlePgrChange = (val: string) => {
    setPgrBaseId(val);
    const pgrIdFinal = val === "none" ? null : val;
    let novIni = dataInicio;
    let novFim = dataFim;
    if (val && val !== "none") {
      const p = pgrs.find((item: any) => item.id === val);
      if (p) {
        if (!novIni && p.data_vigencia_inicio) novIni = p.data_vigencia_inicio;
        if (!novFim && p.data_vigencia_fim) novFim = p.data_vigencia_fim;
        setDataInicio(novIni);
        setDataFim(novFim);
      }
    }
    updateMutation.mutate({
      pgr_base_id: pgrIdFinal,
      data_vigencia_inicio: novIni || null,
      data_vigencia_fim: novFim || null,
    });
  };

  const handleMedicoChange = (val: string) => {
    setMedicoId(val);
    const medIdFinal = val === "none" ? null : val;
    const med = medicos.find((m: any) => m.id === medIdFinal);
    if (med) {
      setMedicoNome(padronizarNome(med.nome));
      setMedicoCrm(med.crm);
      setMedicoUf(med.uf || med.uf_crm || "CE");
      updateMutation.mutate({
        medico_coordenador_id: medIdFinal,
        medico_nome: padronizarNome(med.nome),
        medico_crm: med.crm,
        medico_uf: med.uf || med.uf_crm || null,
      });
    } else {
      updateMutation.mutate({
        medico_coordenador_id: null,
      });
    }
  };

  const preencherMedicoModelo = () => {
    setModoManualMedico(true);
    setMedicoNome("Roger Catunda Rocha");
    setMedicoCrm("6353");
    setMedicoUf("CE");
    toast.success("Dados do Dr. Roger Catunda Rocha preenchidos!");
  };

  const cadastrarMedicoNaTabela = async () => {
    if (!medicoNome || !medicoCrm) {
      toast.error("Informe pelo menos Nome e CRM do médico.");
      return;
    }
    // Antes de cadastrar, procura o mesmo registro (conselho + número + UF).
    // Achou: usa o cadastro existente em vez de criar outro.
    const existente = acharMesmoRegistro(medicos as any[], { crm: medicoCrm, uf_crm: medicoUf || "CE" });
    if (existente) {
      handleMedicoChange(existente.id);
      setModoManualMedico(false);
      toast.info(`Já cadastrado: ${rotuloProfissional(existente)}. Usando o cadastro existente.`);
      return;
    }
    try {
      const { data, error } = await (supabase.from as any)("aso_medicos")
        .insert({
          empresa_id: alvoEmpresaId || null,
          nome: padronizarNome(medicoNome),
          crm: medicoCrm,
          uf_crm: medicoUf || "CE",
          responsavel_pcmso: true,
          ativo: true,
        })
        .select("id")
        .single();

      if (error) throw error;
      toast.success("Médico salvo no banco com sucesso!");
      refetchMedicos();
      if (data) {
        setMedicoId(data.id);
        setModoManualMedico(false);
      }
    } catch (e: any) {
      toast.error("Erro ao salvar médico: " + e.message);
    }
  };

  const handleSalvar = () => {
    const obj: any = {};
    const pgrIdFinal = pgrBaseId === "none" ? null : (pgrBaseId || null);
    const medIdFinal = modoManualMedico ? null : (medicoId === "none" ? null : (medicoId || null));

    obj.pgr_base_id = pgrIdFinal;
    obj.medico_coordenador_id = medIdFinal;
    obj.medico_nome = medicoNome || null;
    obj.medico_crm = medicoCrm || null;
    obj.medico_uf = medicoUf || null;
    obj.data_vigencia_inicio = dataInicio || null;
    obj.data_vigencia_fim = dataFim || null;

    updateMutation.mutate(obj);
  };

  const formDisabled = !perms.canEdit || pcmso.status === "arquivado" || pcmso.status === "substituido";

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Dados Cadastrais da Empresa */}
      {dadosEmpresa && (
        <Card className="bg-slate-50/50 dark:bg-slate-900/30 border shadow-sm">
          <CardHeader className="py-4">
            <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-800 dark:text-slate-200">
              <Building2 className="h-4 w-4 text-primary" /> Dados do Empregador (NR-07)
            </CardTitle>
          </CardHeader>
          <CardContent className="py-2 text-xs grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-muted-foreground">
            <div>
              <span className="font-semibold text-foreground">Empresa:</span> {dadosEmpresa.nome}
            </div>
            <div>
              <span className="font-semibold text-foreground">CNPJ:</span> {dadosEmpresa.cnpj || "—"}
            </div>
            <div>
              <span className="font-semibold text-foreground">Grau de Risco:</span> {dadosEmpresa.grau_risco || "02"}
            </div>
            <div>
              <span className="font-semibold text-foreground">CNAE:</span> {dadosEmpresa.cnae_principal || "—"}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Vínculo com PGR Base */}
      <Card className="border-t-4 border-t-emerald-600 shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Link2 className="h-5 w-5 text-emerald-600" /> Vínculo com PGR Base
          </CardTitle>
          <CardDescription>
            A nova Norma Regulamentadora 07 (NR-07) obriga que o PCMSO seja baseado 
            exclusivamente no inventário de riscos do PGR (NR-01). Selecione o PGR que originou este programa.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>PGR Origem (Obrigatório)</Label>
              {loadPgrs && (
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" /> Buscando PGRs...
                </span>
              )}
            </div>
            <Select 
              value={pgrBaseId} 
              onValueChange={handlePgrChange} 
              disabled={formDisabled || loadPgrs}
            >
              <SelectTrigger>
                <SelectValue placeholder={loadPgrs ? "Carregando..." : "Selecione o PGR Base"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none" className="text-muted-foreground italic">Nenhum vínculo (Não recomendado)</SelectItem>
                {pgrs.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    PGR Versão {p.versao} — Status: {PGR_STATUS_LABEL[p.status as PgrStatus]} 
                    {p.data_vigencia_inicio ? ` (De ${new Date(p.data_vigencia_inicio).toLocaleDateString("pt-BR")})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Médico Coordenador */}
        <Card className="shadow-sm">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Stethoscope className="h-5 w-5 text-blue-600" /> Médico Coordenador
              </CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setModoManualMedico(!modoManualMedico)}
                className="text-xs text-primary"
              >
                {modoManualMedico ? "Selecionar da Lista" : "Digitar Dados"}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {!modoManualMedico ? (
                <div className="space-y-2">
                  <Label>Médico do Trabalho (Responsável Técnico)</Label>
                  <Select 
                    value={medicoId} 
                    onValueChange={handleMedicoChange} 
                    disabled={formDisabled || loadMedicos}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={loadMedicos ? "Carregando..." : "Selecione o Médico"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="text-muted-foreground italic">Selecione...</SelectItem>
                      {medicosUnicos.map((m: any) => (
                        <SelectItem key={m.id} value={m.id}>
                          {rotuloProfissional(m)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {medicos.length === 0 && !loadMedicos && (
                    <div className="rounded-lg p-3 bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-300 space-y-2">
                      <p>Nenhum médico cadastrado na lista. Você pode digitar os dados diretamente:</p>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => setModoManualMedico(true)}>
                          Digitar Nome e CRM
                        </Button>
                        <Button size="sm" variant="secondary" onClick={preencherMedicoModelo}>
                          <Sparkles className="h-3.5 w-3.5 mr-1" /> Usar Dr. Roger Catunda (Padrão)
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 bg-muted/20 p-3 rounded-lg border">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs font-semibold">CRM</Label>
                      <Input
                        placeholder="Ex: 9245 ou 6353"
                        value={medicoCrm}
                        onChange={(e) => setMedicoCrm(e.target.value)}
                        onBlur={async () => {
                          const digitos = medicoCrm.replace(/\D/g, "");
                          if (digitos.length >= 2 && !medicoNome) {
                            const achado = await buscarProfissionalPorCrm(medicoCrm, medicoUf);
                            if (achado) {
                              setMedicoNome(achado.nome);
                              if (achado.uf) setMedicoUf(achado.uf);
                              toast.success(`Médico localizado: ${achado.nome}`);
                            }
                          }
                        }}
                        disabled={formDisabled}
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold">UF CRM</Label>
                      <Input
                        placeholder="Ex: CE"
                        value={medicoUf}
                        onChange={(e) => setMedicoUf(e.target.value.toUpperCase())}
                        disabled={formDisabled}
                      />
                    </div>
                  </div>
                  <div>
                    <Label className="text-xs">Nome Completo do Médico</Label>
                    <Input
                      placeholder="Ex: Carlos Virgilio de Andrade Chaves"
                      value={medicoNome}
                      onChange={(e) => setMedicoNome(e.target.value)}
                      disabled={formDisabled}
                    />
                  </div>
                  <div className="flex gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={cadastrarMedicoNaTabela}
                      className="text-xs flex-1"
                    >
                      <UserPlus className="h-3.5 w-3.5 mr-1" /> Salvar na Base de Médicos
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={preencherMedicoModelo}
                      className="text-xs text-primary"
                    >
                      <Sparkles className="h-3.5 w-3.5 mr-1" /> Padrão
                    </Button>
                  </div>
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                O médico selecionado será o assinante oficial e responsável técnico pelo PCMSO perante a NR-07.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Vigência e Validade */}
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <CalendarRange className="h-5 w-5 text-indigo-600" /> Vigência e Validade
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Data Inicial</Label>
                <Input 
                  type="date" 
                  value={dataInicio} 
                  onChange={(e) => setDataInicio(e.target.value)}
                  disabled={formDisabled}
                />
              </div>
              <div className="space-y-2">
                <Label>Data Final</Label>
                <Input 
                  type="date" 
                  value={dataFim} 
                  onChange={(e) => setDataFim(e.target.value)}
                  disabled={formDisabled}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-4">
              Geralmente a vigência do PCMSO é de 1 ano, acompanhando o ciclo de monitoramento da saúde e do PGR.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Equipe de Saúde e Examinadores Credenciados (NR-07) */}
      <Card className="shadow-sm border-t-4 border-t-blue-500">
        <CardHeader className="py-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <UserCheck className="h-4 w-4 text-blue-600" /> Equipe de Saúde e Examinadores Credenciados (NR-07)
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                Médicos examinadores e Fonoaudiólogos legalmente habilitados cadastrados para a realização e emissão de exames ocupacionais.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setModalProfissionalAberto(true)}
              className="text-xs gap-1.5 shrink-0 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30"
            >
              <UserPlus className="h-3.5 w-3.5" /> Adicionar Médico / Fonoaudiólogo
            </Button>
          </div>
        </CardHeader>
        <CardContent className="py-2">
          {medicos.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              Nenhum profissional cadastrado na base da empresa. Use o botão acima para adicionar.
            </p>
          ) : (
            <div className="space-y-2">
              {!atribuicoesDisponiveis && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded p-2">
                  As atribuições por PCMSO ficam disponíveis após a atualização do banco. Até lá, o PDF lista os
                  profissionais ativos da empresa, cada um uma vez só.
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {medicosUnicos.map((m: any) => {
                  const fono = ehFonoaudiologo(m);
                  const atuais = atribuicoesDe(m);
                  const opcoes: Atribuicao[] = fono ? ["fonoaudiologo", "outro"] : ["examinador", "exame_clinico", "outro"];
                  return (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-lg border bg-slate-50/50 dark:bg-slate-900/20 text-xs flex flex-col gap-1.5 min-w-0"
                    >
                      <span className="font-semibold text-foreground break-words">{padronizarNome(m.nome)}</span>
                      <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0 w-fit">
                        {textoRegistro(m)}
                      </Badge>
                      <div className="flex flex-wrap gap-1">
                        {atuais.includes("coordenador") && (
                          <Badge className="text-[10px] bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200 border-none">
                            {ROTULO_ATRIBUICAO.coordenador}
                          </Badge>
                        )}
                        {opcoes.map((atr) => {
                          const ativa = atuais.includes(atr);
                          return (
                            <button
                              key={atr}
                              type="button"
                              disabled={formDisabled || !atribuicoesDisponiveis}
                              onClick={() => alternarAtribuicao(m, atr)}
                              aria-pressed={ativa}
                              className={`text-[10px] rounded-full border px-2 py-0.5 transition-colors disabled:opacity-60 ${
                                ativa
                                  ? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-200"
                                  : "text-muted-foreground border-dashed hover:bg-muted"
                              }`}
                            >
                              {ativa ? "✓ " : "+ "}
                              {ROTULO_ATRIBUICAO[atr]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {!formDisabled && (
        <div className="flex justify-end pt-4 border-t">
          <Button 
            size="lg" 
            onClick={handleSalvar} 
            disabled={updateMutation.isPending || formDisabled}
            className="w-full sm:w-auto bg-primary hover:bg-primary/90"
          >
            {updateMutation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}
            {pcmso.status === "rascunho" ? "Salvar Dados Iniciais" : "Salvar Alterações"}
          </Button>
        </div>
      )}

      {/* Modal de Cadastro de Profissional (Médico / Fonoaudiólogo) */}
      <PcmsoProfissionalModal
        open={modalProfissionalAberto}
        onOpenChange={setModalProfissionalAberto}
        empresaId={alvoEmpresaId}
        onSuccess={() => refetchMedicos()}
      />
    </div>
  );
}
