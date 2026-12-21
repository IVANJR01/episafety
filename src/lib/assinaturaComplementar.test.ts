import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  arquivoComplementarJaExiste, arquivoComplementarValido, calcularCodigoComplementar, codigoImpressoDaLinha,
  filtrarPendentes, pendenteDeCiencia, textoDoCodigoComplementar, type PendenteHistorico,
} from "./assinaturaComplementar";

const EMPRESA = "11111111-1111-1111-1111-111111111111";
const OUTRA = "22222222-2222-2222-2222-222222222222";
const ARQUIVO = `arquivo:assinaturas-entregas/${EMPRESA}/complementar-${"ab".repeat(20)}.jpg`;

const linha = (over: Partial<PendenteHistorico> = {}): PendenteHistorico => ({
  id: "a1", empresa_id: EMPRESA, funcionario_id: "f1", funcionario_nome: "MARIA SILVA",
  matricula: "344", data_entrega: "2022-05-03T12:00:00.000Z", epi_nome: "LUVA", ca: "123",
  quantidade: 1, motivo: "ENTREGA", excluido_em: null, assinatura: null, assinatura_origem_url: null,
  ...over,
});

describe("pendências da ciência complementar", () => {
  it("deixa de fora excluída, já assinada e a que ainda tem link do CSV", () => {
    expect(pendenteDeCiencia(linha())).toBe(true);
    expect(pendenteDeCiencia(linha({ excluido_em: "2023-01-01" }))).toBe(false);
    expect(pendenteDeCiencia(linha({ assinatura: "arquivo:x" }))).toBe(false);
    expect(pendenteDeCiencia(linha({ assinatura_origem_url: "https://origem/a.png" }))).toBe(false);
  });

  it("não mistura empresa, busca e período, e some se a ficha PDF assinou no intervalo", () => {
    const lista = [
      linha({ id: "ok" }),
      linha({ id: "outra-empresa", empresa_id: OUTRA }),
      linha({ id: "outro-nome", funcionario_nome: "JOAO", matricula: "10", data_entrega: "2022-05-03T12:00:00.000Z" }),
      linha({ id: "fora-do-periodo", data_entrega: "2024-01-10T12:00:00.000Z" }),
      linha({ id: "assinada-no-intervalo", assinatura: "arquivo:assinaturas-entregas/x/ficha.jpg" }),
    ];
    const filtradas = filtrarPendentes(lista, {
      empresaId: EMPRESA, busca: "344", inicio: "2022-01-01", fim: "2022-12-31",
    });
    expect(filtradas.map((l) => l.id)).toEqual(["ok"]);
  });

  it("busca também pelo nome", () => {
    const filtradas = filtrarPendentes(
      [linha(), linha({ id: "b", funcionario_nome: "PEDRO", matricula: "9" })],
      { empresaId: EMPRESA, busca: "maria", inicio: "", fim: "" },
    );
    expect(filtradas).toHaveLength(1);
    expect(filtradas[0].funcionario_nome).toBe("MARIA SILVA");
  });
});

describe("código de 40 caracteres da ciência complementar", () => {
  it("usa id, hora da coleta e arquivo, e muda se um segundo muda", async () => {
    expect(textoDoCodigoComplementar("id1", "2026-12-21T18:04:05+00:00", ARQUIVO))
      .toBe(`id1|2026-12-21T18:04:05+00:00|${ARQUIVO}`);
    const a = await calcularCodigoComplementar("id1", "2026-12-21T18:04:05+00:00", ARQUIVO);
    const b = await calcularCodigoComplementar("id1", "2026-12-21T18:04:06+00:00", ARQUIVO);
    const c = await calcularCodigoComplementar("id2", "2026-12-21T18:04:05+00:00", ARQUIVO);
    expect(a).toHaveLength(40);
    expect(a).toMatch(/^[0-9a-f]{40}$/);
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });

  it("a ficha imprime o código gravado, e não o do sistema anterior", () => {
    const codigo = "a".repeat(40);
    expect(codigoImpressoDaLinha({
      importada: true, assinatura_fonte: "complementar", assinatura_codigo: codigo,
      assinatura_colaborador: ARQUIVO,
    }, "bbbb")).toBe(codigo);
    expect(codigoImpressoDaLinha({
      importada: true, assinatura_fonte: "controle-epi", assinatura_colaborador: ARQUIVO,
    }, "bbbb")).toBe("ASSINADO NO SISTEMA ANTERIOR");
    expect(codigoImpressoDaLinha({ importada: false, assinatura_colaborador: "data:image" }, "cccc")).toBe("cccc");
  });

  it("aceita só o arquivo complementar da própria empresa", () => {
    expect(arquivoComplementarValido(EMPRESA, ARQUIVO)).toBe(true);
    expect(arquivoComplementarValido(OUTRA, ARQUIVO)).toBe(false);
    expect(arquivoComplementarValido(EMPRESA, `arquivo:assinaturas-entregas/${EMPRESA}/outro.jpg`)).toBe(false);
  });
});

describe("migration da ciência complementar", () => {
  const sql = readFileSync(
    resolve(process.cwd(), "supabase/migrations/20261221190000_assinatura_complementar_historico.sql"),
    "utf-8",
  );
  const sqlSemComentario = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

  it("grava só pela função, sem policy de UPDATE na tabela", () => {
    expect(sqlSemComentario).not.toMatch(/create policy[\s\S]*on public\.entregas_importadas[\s\S]*for update/i);
    expect(sql).toContain("security definer");
    expect(sql).toContain("set search_path to ''");
    expect(sql).toContain("extensions.digest");
    expect(sql).toContain("registrar_assinatura_complementar");
  });

  it("bloqueia sobrescrita e exige permissão de editar entregas daquela empresa", () => {
    expect(sql).toContain("and i.assinatura is null");
    expect(sql).toContain("and i.assinatura_origem_url is null");
    expect(sql).toContain("and i.excluido_em is null");
    expect(sql).toContain("has_permission(auth.uid(), 'entregas:edit')");
    expect(sql).toContain("_pode_editar_entregas");
    expect(sql).toContain("empresa_id = p_empresa");
    const update = sql.slice(sql.indexOf("update public.entregas_importadas"), sql.indexOf("if found"));
    expect(update).not.toContain("assinatura_origem_url =");
    expect(update).not.toContain("assinado_em_origem");
    expect(update).not.toContain("assinatura_codigo_origem");
    expect(update).not.toContain("data_entrega");
    expect(update).toContain("assinatura_fonte = 'complementar'");
  });

  it("o código usa id, hora com segundos e a imagem, no mesmo corte de 40", () => {
    expect(sql).toContain("p_id::text || '|' || (to_jsonb(p_assinado_em) #>> '{}') || '|' || p_arquivo");
    expect(sql).toContain("date_trunc('second', now())");
    expect(sql).toMatch(/left\([\s\S]*40/);
  });

  it("o bucket só abre o caminho complementar da empresa do escopo e não deixa regravar", () => {
    expect(sql).toContain("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/complementar-[0-9a-f]{40}");
    expect(sql).not.toContain("[0-9a-f-]{36}");
    expect(sql).toContain("_pode_editar_entregas(((storage.foldername(name))[1])::uuid)");
    expect(sqlSemComentario).not.toContain("update complementar\" on storage.objects for update");
    expect(sql).toContain("v_primeiro");
    expect(sql).toContain("nome_comparavel(v_nome)");
  });

  it("reconhece arquivo complementar que já existe, para reutilizar o caminho", () => {
    expect(arquivoComplementarJaExiste({ statusCode: "409", message: "The resource already exists" })).toBe(true);
    expect(arquivoComplementarJaExiste({ message: "Duplicate" })).toBe(true);
    expect(arquivoComplementarJaExiste({ statusCode: "403", message: "new row violates row-level security" })).toBe(false);
  });

  it("a conferência pública acha o código complementar e devolve a hora da coleta", () => {
    expect(sql).toContain("i.assinatura_codigo = lower(btrim(p_codigo))");
    expect(sql).toContain("i.assinado_em_complementar");
    expect(sql).toContain("Ciência complementar no SafetySoluções");
    expect(sql).toContain("(i.data_entrega at time zone 'America/Sao_Paulo')::date");
  });
});

describe("tela de entregas", () => {
  const tela = readFileSync(resolve(process.cwd(), "src/pages/Entregas.tsx"), "utf-8");

  it("o botão Assinar histórico fica só para quem edita e não usa a contagem das entregas nativas", () => {
    const bloco = tela.slice(tela.indexOf("Assinar histórico") - 400, tela.indexOf("Assinar histórico") + 80);
    expect(bloco).toContain("canEdit");
    expect(bloco).not.toContain("unsignedEntregas");
    expect(tela).toContain("codigoImpressoDaLinha");
  });

  it("o upload complementar não regrava arquivo que já existe", () => {
    const dialogo = readFileSync(resolve(process.cwd(), "src/components/entregas/AssinarHistoricoDialog.tsx"), "utf-8");
    expect(dialogo).toContain("upsert: false");
    expect(dialogo).toContain("arquivoComplementarJaExiste");
    expect(dialogo).not.toContain("upsert: true");
  });
});
