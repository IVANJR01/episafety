import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { LayoutDashboard, FileText, Users, Stethoscope, Plus, ListChecks, Briefcase, Upload, Layers, BarChart3, Shield, MapPin, ClipboardList, Settings, UserCheck } from "lucide-react";
import AsoDashboard from "./AsoDashboard";
import AsoList from "./AsoList";
import AsoNovo from "./AsoNovo";
import AsoFuncoes from "./AsoFuncoes";
import AsoImport from "./AsoImport";
import AsoLote from "./AsoLote";
import AsoRelatorios from "./AsoRelatorios";
import AsoLocaisEmissao from "./AsoLocaisEmissao";
import AsoExames from "./AsoExames";
import AsoImportarAnexados from "./AsoImportarAnexados";
import AsoDiagnostico from "@/components/aso/AsoDiagnostico";
import VoltarParaCentral from "@/components/documentacao/VoltarParaCentral";

const ABAS_NO_ENDERECO = ["dashboard", "asos", "exames", "locais", "relatorios"];

export default function AsoModule() {
  const navigate = useNavigate();
  // A aba principal fica no endereço (?aba=asos, ?aba=exames...), para o
  // menu lateral abrir direto em "ASO" ou "Exames" e o voltar do navegador
  // funcionar. As telas internas (novo, importar...) continuam só no estado.
  const [searchParams, setSearchParams] = useSearchParams();
  const abaDoEndereco = searchParams.get("aba");
  const [tab, setTabInterna] = useState(
    abaDoEndereco && ABAS_NO_ENDERECO.includes(abaDoEndereco) ? abaDoEndereco : "dashboard",
  );

  useEffect(() => {
    if (abaDoEndereco && ABAS_NO_ENDERECO.includes(abaDoEndereco)) setTabInterna(abaDoEndereco);
  }, [abaDoEndereco]);

  const setTab = (nova: string) => {
    setTabInterna(nova);
    if (ABAS_NO_ENDERECO.includes(nova) && nova !== abaDoEndereco) {
      const params = new URLSearchParams(searchParams);
      params.set("aba", nova);
      setSearchParams(params, { replace: true });
    }
  };
  const [editingId, setEditingId] = useState<string | null>(null);

  const openNovo = (id?: string) => {
    setEditingId(id ?? null);
    setTab("novo");
  };

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1400px] mx-auto">
      <VoltarParaCentral />
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-2">
            <FileText className="h-7 w-7 text-primary" />
            Exames
          </h1>
          <p className="text-sm text-muted-foreground">Controle de exames ocupacionais, ASOs, vencimentos e renovações.</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => navigate("/rh/asos")} className="text-xs gap-1.5 bg-white shadow-2xs">
            <UserCheck className="w-4 h-4 text-indigo-600" />
            Emitir ASO (Portal RH)
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate("/pcmso/dashboard")} className="text-xs gap-1.5 bg-white shadow-2xs">
            <ClipboardList className="w-4 h-4 text-teal-600" />
            Documentos PCMSO (NR-07)
          </Button>
        </div>
      </div>

      <Tabs value={tab === "novo" || tab === "importar_anexados" ? "asos" : tab} onValueChange={setTab} className="w-full">
        <TabsList className="flex flex-wrap h-auto">
          <TabsTrigger value="dashboard" className="gap-1"><LayoutDashboard className="h-4 w-4" />Dashboard</TabsTrigger>
          <TabsTrigger value="asos" className="gap-1"><FileText className="h-4 w-4" />ASOs</TabsTrigger>
          <TabsTrigger value="exames" className="gap-1"><Stethoscope className="h-4 w-4" />Exames</TabsTrigger>
          <TabsTrigger value="locais" className="gap-1"><MapPin className="h-4 w-4" />Locais</TabsTrigger>
          <TabsTrigger value="relatorios" className="gap-1"><BarChart3 className="h-4 w-4" />Relatórios</TabsTrigger>
        </TabsList>

        <TabsContent value="dashboard" className="mt-4"><AsoDashboard /></TabsContent>
        <TabsContent value="asos" className="mt-4">
          {tab === "novo" ? (
            <AsoNovo editingId={editingId} onSaved={() => setTab("asos")} />
          ) : tab === "importar_anexados" ? (
            <AsoImportarAnexados onVoltar={() => setTab("asos")} />
          ) : (
            <div className="space-y-4">
              <div className="flex justify-end gap-2">
                {/*
                  * Muitos ASOs foram anexados direto no dossiê e o módulo não
                  * os conhece: não geram vencimento nem entram no Relatório
                  * Analítico. Esta porta traz esses papéis para cá.
                  */}
                <Button variant="outline" onClick={() => setTab("importar_anexados")}>
                  <Upload className="h-4 w-4 mr-2" />Importar anexados
                </Button>
                <Button onClick={() => openNovo()}><Plus className="h-4 w-4 mr-2" />Novo ASO</Button>
              </div>
              <AsoList onEdit={openNovo} />
            </div>
          )}
        </TabsContent>
        <TabsContent value="exames" className="mt-4"><AsoExames /></TabsContent>
        <TabsContent value="locais" className="mt-4"><AsoLocaisEmissao /></TabsContent>
        <TabsContent value="relatorios" className="mt-4"><AsoRelatorios /></TabsContent>
      </Tabs>
    </div>
  );
}