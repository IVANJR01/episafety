import { describe, expect, it } from "vitest";
import { gerarOsPdf, OsPdfContext } from "./osPdf";
import { OrdemServicoSst } from "./osTypes";

/*
 * PDF da OS com dados FICTÍCIOS, no formato da OS do GES-02 COSTURA que
 * saiu ruim em dezembro/2026: 3 riscos, sem EPI, texto colado com quebra
 * no meio da frase.
 */
function osFicticia(extra: Partial<OrdemServicoSst> = {}): OrdemServicoSst {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    empresa_id: "00000000-0000-4000-8000-000000000002",
    ghe_id: null, funcao_id: null, funcionario_id: null,
    escopo: "ghe",
    titulo: "Ordem de Serviço — GES-02 — COSTURA",
    atividades: "Auxilia nas atividades de costura, preparação, separação, conferência, organização e distribuição de peças e materiais, abastecimento de máquinas e apoio às operações\nprodutivas, preparando os produtos para as etapas seguintes do processo de produção.",
    riscos_snapshot: [
      { grupo: "ergonomico", descricao: "Psicossociais", fonte: "Excesso de demandas no trabalho (sobrecarga)", exposicao: "continua" },
      { grupo: "ergonomico", descricao: "Postura inadequada", fonte: "Permanência sentada e movimentos repetitivos.", exposicao: "continua", lesoes: "Dores lombares" },
      { grupo: "acidente", descricao: "Perfuração", fonte: "Contato acidental com a agulha da máquina de costura.", exposicao: "continua" },
    ],
    epis_snapshot: [],
    medidas_preventivas: "Ajuste da cadeira e bancada, pausas e alternância de atividades.\nCuidados durante a operação da máquina",
    /* Os textos padrão que a tela preenche, no tamanho real. */
    proibicoes: "É proibido executar a atividade sem os EPIs indicados, sem treinamento, sob efeito de álcool ou substâncias entorpecentes, ou fora dos procedimentos operacionais estabelecidos.",
    procedimentos_acidente: "Em caso de acidente: interromper a atividade, prestar primeiros socorros, acionar o supervisor imediato e o SESMT, isolar o local e comunicar formalmente para abertura de CAT.",
    responsabilidades: null,
    responsavel_tecnico_nome: "Técnico Fictício de Segurança",
    responsavel_tecnico_registro: "00000/UF",
    status: "emitida", versao: 1, data_emissao: "2026-12-15",
    pdf_hash: null, pdf_drive_view_link: null, pdf_gerado_em: null,
    created_at: "2026-12-15T00:00:00Z", updated_at: "2026-12-15T00:00:00Z",
    ...extra,
  };
}

function contexto(os = osFicticia()): OsPdfContext {
  return {
    os,
    empresaNome: "EMPRESA FICTÍCIA DE CONFECÇÃO LTDA",
    empresaCnpj: "11222333000181",
    empresaCidade: "Cidade Exemplo", empresaUf: "CE",
    gheNome: "GES-02 — COSTURA",
    funcaoNome: "AUXILIAR DE COSTURA",
    funcionarioNome: "PESSOA FICTÍCIA DA SILVA",
    funcionarioMatricula: null,
  };
}

/* Cada texto escrito no PDF (jsPDF grava sem compressão), com a página e a altura em mm. */
interface TextoNaPagina { pagina: number; yMm: number; texto: string }
function textosDoPdf(doc: ReturnType<typeof gerarOsPdf>): TextoNaPagina[] {
  const paginas = (doc as unknown as { internal: { pages: string[][] } }).internal.pages;
  const saida: TextoNaPagina[] = [];
  paginas.forEach((conteudo, i) => {
    if (!conteudo) return;
    for (const m of conteudo.join("\n").matchAll(/([\d.]+) ([\d.]+) Td\s*\((.*?)\) Tj/g)) {
      saida.push({ pagina: i, yMm: 297 - (Number(m[2]) * 25.4) / 72, texto: m[3] });
    }
  });
  return saida;
}
function textoDoPdf(ctx: OsPdfContext): string {
  return textosDoPdf(gerarOsPdf(ctx)).map((t) => t.texto).join(" ");
}

describe("PDF da Ordem de Serviço", () => {
  /* Para olhar o PDF: OS_PDF_AMOSTRA=/caminho/amostra.pdf npx vitest run src/lib/osPdf.test.ts */
  it.runIf(!!process.env.OS_PDF_AMOSTRA)("grava a amostra fictícia", async () => {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(process.env.OS_PDF_AMOSTRA as string, Buffer.from(gerarOsPdf(contexto()).output("arraybuffer")));
  });

  it("a OS típica ocupa no máximo duas páginas, com ciência e assinatura juntas na última", () => {
    const doc = gerarOsPdf(contexto());
    expect(doc.getNumberOfPages()).toBeLessThanOrEqual(2);
    const paginas = (doc as unknown as { internal: { pages: string[][] } }).internal.pages.slice(1).map((p) => p.join("\n"));
    const ultima = paginas[paginas.length - 1];
    expect(ultima).toMatch(/Declaro que recebi/);
    expect(ultima).toMatch(/PESSOA FICT/);
    // A assinatura não fica sozinha: emergência e direito de recusa vêm junto.
    expect(ultima).toMatch(/EM CASO DE EMERG/);
    expect(ultima).toMatch(/DIREITO DE RECUSA/);
  });

  it("não usa a palavra 'proibido': a seção é 'Procedimentos específicos', no tom do modelo", () => {
    // A OS de teste traz gravado o texto antigo ("É proibido executar...").
    const t = textoDoPdf(contexto());
    expect(t).toMatch(/PROCEDIMENTOS ESPEC\S*FICOS/);
    expect(t).not.toMatch(/PROIBI\S*ES/);
    expect(t).not.toMatch(/proibid/i);
    expect(t).toMatch(/Toda atividade deve ser iniciada/);
  });

  it("o texto que o técnico escreveu à mão em 'Procedimentos específicos' é respeitado", () => {
    const t = textoDoPdf(contexto(osFicticia({ proibicoes: "Texto próprio do técnico sobre o procedimento." })));
    expect(t).toMatch(/Texto pr\S*prio do t\S*cnico/);
    expect(t).not.toMatch(/Toda atividade deve ser iniciada/);
  });

  it("tem as seções genéricas do modelo: obrigações, emergência e direito de recusa — sem termo de obra", () => {
    const t = textoDoPdf(contexto());
    expect(t).toMatch(/7\. OBRIGA\S*ES DO TRABALHADOR/);
    expect(t).toMatch(/9\. EM CASO DE EMERG\S*NCIA/);
    expect(t).toMatch(/10\. DIREITO DE RECUSA/);
    expect(t).toMatch(/11\. CI\S*NCIA DO TRABALHADOR E ASSINATURAS/);
    expect(t).not.toMatch(/canteiro|subesta|\bobra\b|linhas de transmiss/i);
    // O conteúdo de cada seção, não só o título.
    expect(t).toMatch(/acione imediatamente o respons\S*vel pelo servi\S*o ou o SESMT/);
    expect(t).toMatch(/risco grave e iminente/);
    expect(t).toMatch(/Submeter-se aos exames m\S*dicos/);
  });

  it("OS com o texto antigo de 'Responsabilidades' gravado sai com as obrigações novas", () => {
    const antigo = "Cumprir integralmente as medidas de segurança; usar corretamente os EPIs fornecidos; comunicar imediatamente ao superior qualquer condição insegura; não realizar atividade para a qual não tenha sido treinado.";
    const t = textoDoPdf(contexto(osFicticia({ responsabilidades: antigo })));
    expect(t).toMatch(/Submeter-se aos exames m\S*dicos/);
    expect(t).not.toMatch(/Cumprir integralmente as medidas/);
  });

  it("tem a declaração de ciência e a linha de local e data", () => {
    const t = textoDoPdf(contexto());
    expect(t).toMatch(/Declaro que recebi, li e compreendi/);
    expect(t).toMatch(/Cidade Exemplo\/CE, ____\/____\/________/);
  });

  it("riscos como o técnico escreve: tipo de agente e os agentes na mesma linha", () => {
    const linhas = textosDoPdf(gerarOsPdf(contexto()));
    const erg = linhas.find((l) => /^Ergon\S*mico:$/.test(l.texto));
    expect(erg).toBeTruthy();
    const agentes = linhas.find((l) => l.texto === "Psicossociais, Postura inadequada");
    expect(agentes).toBeTruthy();
    expect(Math.abs((agentes as TextoNaPagina).yMm - (erg as TextoNaPagina).yMm)).toBeLessThan(0.5);
    expect(linhas.some((l) => /^Acidente:$/.test(l.texto))).toBe(true);
    // Fonte, exposição e danos ficam no PGR, não na OS.
    const t = linhas.map((l) => l.texto).join(" ");
    expect(t).not.toMatch(/Fonte geradora|Poss\S*veis danos|Exposi\S*o/);
    expect(t).not.toMatch(/Dores lombares|agulha da m/);
  });

  it("assinam o trabalhador e a empresa — o responsável técnico não aparece", () => {
    const t = textoDoPdf(contexto());
    expect(t).toMatch(/EMPRESA FICT\S* DE CONFEC\S* LTDA/);
    expect(t).toMatch(/Empregador \S* CNPJ 11\.222\.333\/0001-81/);
    expect(t).not.toMatch(/T\S*cnico Fict\S*cio|00000\/UF|Respons\S*vel t\S*cnico/);
  });

  it("junta a quebra de linha do meio da frase (as duas palavras na mesma linha do PDF)", () => {
    const linhas = textosDoPdf(gerarOsPdf(contexto())).map((t) => t.texto);
    expect(linhas.some((l) => /opera\S*es produtivas/.test(l))).toBe(true);
  });

  it("CNPJ pontuado e data de emissão certa", () => {
    const t = textoDoPdf(contexto());
    expect(t).toMatch(/11\.222\.333\/0001-81/);
    expect(t).toMatch(/15\/12\/2026/);
  });

  it("com qualquer número de riscos, nada é escrito por cima do rodapé", () => {
    for (let n = 1; n <= 40; n++) {
      const grupos = ["fisico", "quimico", "biologico", "ergonomico", "acidente"];
      const riscos = Array.from({ length: n }, (_, i) => ({
        grupo: grupos[i % 5], descricao: `Agente fictício número ${i + 1} com nome comprido`, fonte: "Fonte fictícia", exposicao: "intermitente",
      }));
      const doc = gerarOsPdf(contexto(osFicticia({ riscos_snapshot: riscos })));
      const corpo = textosDoPdf(doc).filter((t) => !/^P\S*gina \d|vers\S*o 1$/.test(t.texto));
      const fora = corpo.filter((t) => t.yMm > 286);
      expect(fora, `com ${n} riscos`).toEqual([]);
    }
  });

  it("OS longa passa para outra página sem partir a ciência da assinatura", () => {
    const longo = Array.from({ length: 12 }, (_, i) =>
      `Parágrafo fictício ${i + 1} da descrição das atividades, longo o bastante para ocupar algumas linhas do documento e empurrar a ciência.`).join("\n\n");
    const doc = gerarOsPdf(contexto(osFicticia({ atividades: longo })));
    const paginas = doc.getNumberOfPages();
    expect(paginas).toBeGreaterThan(1);
    // Declaração e assinaturas estão na mesma (última) página.
    const porPagina = (doc as unknown as { internal: { pages: string[][] } }).internal.pages.slice(1).map((p) => p.join("\n"));
    const ultima = porPagina[porPagina.length - 1];
    expect(ultima).toMatch(/Declaro que recebi/);
    expect(ultima).toMatch(/PESSOA FICT/);
  });
});
