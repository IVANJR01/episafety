import { acharMesmoRegistro, padronizarNome, rotuloProfissional } from "@/lib/profissionalSaude";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Pencil, Plus, Trash2, ClipboardList, ArrowUpRight } from "lucide-react";
import { toast } from "sonner";
import { buscarProfissionalPorCrm } from "@/lib/consultaCrm";

export default function AsoMedicos() {
  const navigate = useNavigate();
  const { empresaId } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<any>({ nome: "", crm: "", uf_crm: "", cpf: "", email: "", telefone: "", responsavel_pcmso: false, ativo: true });

  const { data: medicos = [] } = useQuery({
    queryKey: ["aso-medicos", empresaId],
    enabled: !!empresaId,
    queryFn: async () => {
      // Empresa ativa apenas — sem mash-up entre empresas.
      const { data, error } = await supabase.from("aso_medicos").select("*")
        .eq("empresa_id", empresaId!).order("nome");
      if (error) throw error;
      return data || [];
    },
  });

  const openNew = () => {
    setEditing(null);
    setForm({ nome: "", crm: "", uf_crm: "CE", cpf: "", email: "", telefone: "", responsavel_pcmso: false, ativo: true });
    setOpen(true);
  };

  const openEdit = (m: any) => {
    setEditing(m);
    setForm({ ...m });
    setOpen(true);
  };

  const save = async () => {
    if (!form.nome || !form.crm) return toast.error("Nome e CRM são obrigatórios");
    const payload = { ...form, nome: padronizarNome(form.nome), empresa_id: form.empresa_id ?? empresaId };
    delete payload.created_at; delete payload.updated_at;
    // Mesmo conselho + número + UF já cadastrado (ativo): não cria nem duplica.
    if (payload.ativo !== false) {
      const outro = acharMesmoRegistro(
        (medicos as any[]).filter((m) => !editing || m.id !== editing.id),
        { crm: payload.crm, uf_crm: payload.uf_crm },
      );
      if (outro) return toast.error(`Já existe cadastro ativo com este registro: ${rotuloProfissional(outro)}.`);
    }
    const { error } = editing
      ? await supabase.from("aso_medicos").update(payload).eq("id", editing.id)
      : await supabase.from("aso_medicos").insert(payload);
    if (error) return toast.error(error.message);
    toast.success("Médico salvo");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["aso-medicos"] });
  };

  const remove = async (id: string) => {
    if (!confirm("Excluir este médico?")) return;
    const { error } = await supabase.from("aso_medicos").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Excluído");
    qc.invalidateQueries({ queryKey: ["aso-medicos"] });
  };

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
          <div>
            <h3 className="font-semibold text-slate-800">Médicos do Trabalho (NR-07)</h3>
            <p className="text-xs text-muted-foreground">
              Cadastro e credenciamento de médicos examinadores e coordenador do PCMSO.
            </p>
          </div>
          <Button onClick={openNew} className="bg-slate-900 hover:bg-slate-800 text-white text-xs gap-1.5 h-8">
            <Plus className="h-3.5 w-3.5" />
            Novo médico
          </Button>
        </div>
        <div className="rounded-lg border overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Nome</TableHead><TableHead>CRM</TableHead><TableHead>E-mail</TableHead>
              <TableHead>PCMSO</TableHead><TableHead>Ativo</TableHead><TableHead className="text-right">Ações</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {medicos.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-6">Nenhum médico cadastrado.</TableCell></TableRow>}
              {medicos.map((m: any) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.nome}</TableCell>
                  <TableCell>{m.crm}{m.uf_crm ? `/${m.uf_crm}` : ""}</TableCell>
                  <TableCell>{m.email || "—"}</TableCell>
                  <TableCell>{m.responsavel_pcmso ? "Sim" : "Não"}</TableCell>
                  <TableCell>{m.ativo ? "Sim" : "Não"}</TableCell>
                  <TableCell className="text-right">
                    <Button size="icon" variant="ghost" onClick={() => openEdit(m)}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => remove(m.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>{editing ? "Editar médico" : "Cadastrar novo médico"}</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>CRM *</Label>
                <Input
                  value={form.crm}
                  onChange={(e) => setForm({ ...form, crm: e.target.value })}
                  onBlur={async () => {
                    const digitos = (form.crm || "").replace(/\D/g, "");
                    if (digitos.length >= 2 && !form.nome) {
                      const achado = await buscarProfissionalPorCrm(form.crm, form.uf_crm);
                      if (achado) {
                        setForm((prev: any) => ({
                          ...prev,
                          nome: achado.nome,
                          uf_crm: achado.uf || prev.uf_crm || "CE",
                          telefone: achado.telefone || prev.telefone,
                          email: achado.email || prev.email,
                          cpf: achado.cpf || prev.cpf,
                          responsavel_pcmso: achado.responsavel_pcmso ?? prev.responsavel_pcmso,
                        }));
                        toast.success(`Médico localizado: ${achado.nome}`);
                      }
                    }
                  }}
                  placeholder="Ex: 9245"
                />
              </div>
              <div>
                <Label>UF</Label>
                <Input
                  value={form.uf_crm || ""}
                  maxLength={2}
                  onChange={(e) => setForm({ ...form, uf_crm: e.target.value.toUpperCase() })}
                  placeholder="CE"
                />
              </div>
              <div className="col-span-2">
                <Label>Nome completo *</Label>
                <Input
                  value={form.nome}
                  onChange={(e) => setForm({ ...form, nome: e.target.value })}
                  placeholder="Ex: Carlos Virgilio de Andrade Chaves"
                />
              </div>
              <div><Label>CPF</Label><Input value={form.cpf || ""} onChange={(e) => setForm({ ...form, cpf: e.target.value })} /></div>
              <div><Label>Telefone</Label><Input value={form.telefone || ""} onChange={(e) => setForm({ ...form, telefone: e.target.value })} /></div>
              <div className="col-span-2"><Label>E-mail</Label><Input type="email" value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div className="flex items-center gap-2"><Switch checked={form.responsavel_pcmso} onCheckedChange={(v) => setForm({ ...form, responsavel_pcmso: v })} /><Label>Responsável PCMSO</Label></div>
              <div className="flex items-center gap-2"><Switch checked={form.ativo} onCheckedChange={(v) => setForm({ ...form, ativo: v })} /><Label>Ativo</Label></div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button onClick={save}>Salvar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
