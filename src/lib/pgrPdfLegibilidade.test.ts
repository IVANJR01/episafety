import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, type PgrPdfContext } from "./pgrPdf";
import { CLASSE_TEXTO_HEX, CLASSES_ORDENADAS } from "./pgrMatriz";

/*
 * Defeitos encontrados abrindo o PDF e conferindo página por página. Todos
 * saíam impressos no documento que vai para o cliente.
 */

const item = (n: number, grupo: string, perigo: string, p: number, s: number) => ({
  id: `i${n}`, ghe_id: "g1", grupo, perigo_descricao: perigo,
  fonte_geradora: "Máquinas do setor", tipo_exposicao: "continua", avaliacao_tipo: "quantitativa",
  severidade: s, probabilidade: p,
  classificacao: ["", "trivial", "toleravel", "moderado", "substancial", "intoleravel"][
    p * s <= 3 ? 1 : p * s <= 8 ? 2 : p * s <= 12 ? 3 : p * s <= 15 ? 4 : 5],
  necessita_acao: p * s >= 9, trabalhadores_expostos: 12,
  controles_existentes: "Enclausuramento parcial", setor_id: "s1", lesoes: "PAIR",
});

const CTX: PgrPdfContext = {
  doc: { id: "d1", empresa_id: "e1", unidade_id: null, versao: 1, status: "rascunho",
    data_emissao: "2026-03-15", data_vigencia_inicio: "2026-03-15", data_vigencia_fim: "2028-03-14",
    resp_tec_nome: "Maria Souza", resp_tec_registro: "CREA 12345/CE" } as never,
  empresaNome: "EMPRESA TESTE LTDA", empresaCnpj: "11.222.333/0001-44", unidadeNome: null,
  inventario: [
    item(1, "fisico", "Ruído contínuo", 4, 3),
    item(2, "quimico", "Poeira de algodão", 3, 4),
    item(3, "psicossocial", "Sobrecarga de demandas", 5, 5),
    item(4, "ergonomico", "Postura sentada prolongada", 4, 2),
    item(5, "acidente", "Queda de materiais", 2, 3),
    item(6, "biologico", "Contato com fungos", 1, 2),
  ] as never,
  acoes: [{ id: "a1", descricao: "Enclausurar as máquinas", what: "Enclausurar as máquinas",
    why: "Reduzir o ruído", where_local: "Costura", prazo: "2026-06-30",
    how: "Serviço especializado", status: "programada", who: "Empresa",
    classe_risco: "moderado", data_conclusao: null }] as never,
  evidencias: [], revisoes: [], assinaturas: [],
  ghes: { g1: "GES 3.1 — Costura" }, textos: {},
  unidades: [{ id: "e1", nome: "EMPRESA TESTE LTDA", cnpj: "11.222.333/0001-44", cidade: "Fortaleza", uf: "CE" }] as never,
  responsaveis: [], ambientes: [], processos: [], setores: [{ id: "s1", nome: "COSTURA" }],
  gesDetalhes: [], funcoes: [], atividades: [],
};

/** O texto que o PDF realmente imprime. */
async function textoDoPdf(comMarca = false) {
  const pdf = await render(CTX, { qrUrl: "https://exemplo/validar", pdfVersao: 1, comMarca });
  return Buffer.from(pdf.output("arraybuffer")).toString("latin1");
}

/* Comentário não é documento: os blocos de explicação citam o jeito antigo. */
const FONTE = fs
  .readFileSync(path.resolve(__dirname, "pgrPdf.ts"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

describe("o inventário imprime o agente em português", () => {
  it("não deixa escapar o nome do enum do banco", async () => {
    const pdf = await textoDoPdf();
    /* Saía "[fisico] Ruído contínuo" — minúsculo, sem acento, entre colchetes. */
    for (const enumBruto of ["[fisico]", "[quimico]", "[biologico]", "[ergonomico]", "[psicossocial]", "[acidente]"]) {
      expect(pdf, `enum cru ${enumBruto} no documento`).not.toContain(enumBruto);
    }
  }, 30_000);

  it("usa o rótulo com acento", async () => {
    expect(FONTE).toContain("GRUPO_LABEL[i.grupo]");
  });
});

describe("a matriz sai legível", () => {
  it("o número da célula usa a cor que se lê em cima do fundo", () => {
    /*
     * Com as cores oficiais (amarelo FFFF00, verde 92D050, azul 00B0F0) o
     * branco fixo sumia: metade dos números da matriz ficava invisível.
     */
    expect(FONTE).toContain("CLASSE_TEXTO_HEX[c]");
    expect(FONTE).not.toMatch(/setTextColor\(255\);\s*b\.doc\.setFontSize\(8\);/);
  });

  it("só o Intolerável leva letra branca", () => {
    expect(CLASSE_TEXTO_HEX.intoleravel).toEqual([255, 255, 255]);
    for (const c of CLASSES_ORDENADAS.filter((x) => x !== "intoleravel")) {
      expect(CLASSE_TEXTO_HEX[c], `${c} deveria ter letra preta`).toEqual([0, 0, 0]);
    }
  });
});

describe("o plano de ação imprime português, não o banco", () => {
  /*
   * O plano virou tabela 5W2H em página deitada, no formato da planilha —
   * antes era uma lista de parágrafos. As regras continuam as mesmas: o que
   * sai impresso é português, e campo vazio é campo vazio, não travessão.
   */
  it("a coluna de status mostra o rótulo, não o valor do enum", async () => {
    const pdf = await textoDoPdf();
    expect(pdf).toContain("Programada");
    /* "programada" minúsculo é o nome do enum no banco. */
    expect(pdf).not.toContain("(programada)");
  }, 30_000);

  it("traz as colunas do 5W2H e o cronograma dos doze meses", async () => {
    /* Remontado: cabeçalho de coluna estreita sai partido em dois pedaços. */
    const pdf = [...(await textoDoPdf()).matchAll(/\((.*?)\) Tj/g)]
      .map((m) => m[1]).join(" ").replace(/\s+/g, " ");
    for (const coluna of ["O QU", "POR QU", "COMO?", "ONDE?", "QUANTO?", "PRAZO", "RESPON", "STATUS"]) {
      expect(pdf, `faltou a coluna ${coluna}`).toContain(coluna);
    }
    expect(pdf, "faltou o cronograma").toContain("CRONOGRAMA");
  }, 30_000);

  it("o prazo final sai formatado como DD/MM/AAAA", async () => {
    const comPrazo = {
      ...CTX,
      acoes: [{ ...(CTX.acoes as never as Record<string, unknown>[])[0], prazo: "2026-10-25" }],
    } as PgrPdfContext;
    const pdf = await render(comPrazo, { qrUrl: "https://exemplo/validar", pdfVersao: 1, comMarca: false });
    expect(Buffer.from(pdf.output("arraybuffer")).toString("latin1")).toContain("25/10/2026");
  }, 30_000);
});

describe("a marca d'água não atravessa o título da capa", () => {
  it("na capa ela é horizontal; no miolo, diagonal", () => {
    const timbrado = fs
      .readFileSync(path.resolve(__dirname, "pdfTimbrado.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    /* A diagonal subia pela direita e cortava a sigla do documento. */
    expect(timbrado).toContain("if (p === 1) {");
    expect(timbrado).toContain("charSpace: ESPACO");
    /*
     * Centralizada pela largura REAL da página, não pelos 105 mm de um A4 em
     * pé: o inventário e o plano saem em página deitada, e ali 105 não é o
     * meio da folha.
     */
    expect(timbrado).toContain("larguraPagina / 2 - larg / 2");
  });
});

describe("defeitos vistos num PGR real de 14 páginas", () => {
  /**
   * Uma ação cujo "o quê" tem quebra de linha no cadastro.
   *
   * O jsPDF quebra em \n: o título virou três linhas, mas só uma altura era
   * reservada, e as duas de baixo saíram POR CIMA do 5W2H. Texto impresso
   * sobre texto, num documento que vai para fiscalização.
   */
  const acaoComQuebra = {
    id: "a9",
    descricao: "Controle para: Mobiliário; Computador",
    what: 'Implantar controle do risco "Mobiliário; Computador"\n\nKit Ergonômico- Suporte Para Notebook, Apoios Para pés, Mousepad e Apoio Para Teclado',
    why: "Risco classificado como MODERADO no inventário.",
    where_local: "01", prazo: "2026-12-22", how: "Será por meio de compra e instalar",
    status: "pendente", who: "Verificar", classe_risco: "moderado", data_conclusao: null,
  };

  /**
   * Onde cada texto foi desenhado.
   *
   * O PDF escreve em blocos "BT ... x y Td (texto) Tj ... ET": o Td que vale
   * para um texto é o último antes dele DENTRO do mesmo BT. Pegar o último Td
   * do arquivo inteiro, como eu tinha feito antes, lia a posição de outro
   * bloco — e o teste passava mesmo com o defeito de volta.
   */
  function posicoesDoTexto(pdf: { output: (t: string) => ArrayBuffer }) {
    const bruto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    const achados: { texto: string; y: number }[] = [];
    for (const bloco of bruto.split("BT").slice(1)) {
      const corpo = bloco.split("ET")[0];
      let y = NaN;
      let entrelinha = 0;
      for (const m of corpo.matchAll(
        /(-?[\d.]+) TL|(-?[\d.]+) (-?[\d.]+) Td|(T\*)|\((.*?)\) Tj/g,
      )) {
        if (m[1] !== undefined) entrelinha = Number(m[1]);
        else if (m[3] !== undefined) y = Number(m[3]);
        /* T* desce uma entrelinha: é assim que o jsPDF escreve a 2ª linha de
           um texto de várias linhas, sem emitir outro Td. Sem contar isto, o
           extrator dava a TODAS as linhas a altura da primeira — e o teste
           passava com o defeito de volta. */
        else if (m[4] !== undefined) y -= entrelinha;
        else achados.push({ texto: m[5]!, y });
      }
    }
    return achados;
  }

  const alturaDe = (pos: { texto: string; y: number }[], trecho: string) => {
    const achado = pos.find((p) => p.texto.includes(trecho));
    expect(achado, `"${trecho}" não foi impresso`).toBeTruthy();
    return achado!.y;
  };

  it("medida com quebra de linha no cadastro sai inteira, numa célula só", async () => {
    /*
     * No plano em lista de parágrafos, a quebra de linha vinda do cadastro
     * fazia o título ocupar três linhas sem altura reservada, e o texto saía
     * por cima do 5W2H. Agora o plano é tabela, e a tabela MEDE o que
     * desenha — a geometria deixou de ser o risco.
     *
     * O que sobrou para garantir é que nada se perde no caminho: a medida
     * inteira precisa continuar impressa, em uma única célula.
     */
    const pdf = await render({ ...CTX, acoes: [acaoComQuebra] as never }, {
      qrUrl: "https://exemplo/validar", pdfVersao: 1, comMarca: false,
    });
    const texto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    for (const pedaco of ["Implantar controle", "Kit", "Ergon", "Teclado"]) {
      expect(texto, `"${pedaco}" sumiu da medida`).toContain(pedaco);
    }
    /*
     * E que a quebra de linha tenha virado espaço. Comparando com a mesma
     * ação já sem a quebra: se o \n ainda passasse, a célula ganharia uma
     * linha em branco e o documento teria mais linhas desenhadas que o outro.
     */
    const semQuebra = {
      ...acaoComQuebra,
      what: acaoComQuebra.what.replace(/\s*\n+\s*/g, " "),
    };
    const pdfSemQuebra = await render({ ...CTX, acoes: [semQuebra] as never }, {
      qrUrl: "https://exemplo/validar", pdfVersao: 1, comMarca: false,
    });
    expect(posicoesDoTexto(pdf).length).toBe(posicoesDoTexto(pdfSemQuebra).length);
  }, 30_000);

  it("o inventário não afirma que ninguém está exposto", async () => {
    const semExpostos = {
      ...CTX,
      inventario: (CTX.inventario as never as Record<string, unknown>[]).map((i) => ({
        ...i, trabalhadores_expostos: 0,
      })),
    } as PgrPdfContext;
    const pdf = await render(semExpostos, { qrUrl: "https://exemplo/validar", pdfVersao: 1, comMarca: false });
    const texto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    /* Saía "0 expostos" em todas as linhas — o contrário do que o inventário registra. */
    expect(texto).not.toContain("0 expostos");
    /* A faixa do GES diz que o número não foi informado, em vez de zero. */
    expect(texto).toContain("Trabalhadores expostos: n\xe3o informado");
  }, 30_000);

  it("mostra o número de expostos do grupo quando ele existe", async () => {
    /* O número vive na faixa do GES, que é o grupo exposto da letra "e". */
    const umExposto = {
      ...CTX,
      inventario: [{ ...(CTX.inventario as never as Record<string, unknown>[])[0], trabalhadores_expostos: 7 }],
    } as PgrPdfContext;
    const pdf = await render(umExposto, { qrUrl: "https://exemplo/validar", pdfVersao: 1, comMarca: false });
    const texto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    expect(texto).toContain("Trabalhadores expostos: 7");
    expect(texto).not.toContain("n\xe3o informado");
  }, 30_000);

  /*
   * O teste que havia aqui conferia que a seção de Ambientes não descrevia o
   * mesmo lugar duas vezes. Essa seção saiu do PDF, então o teste passaria
   * por não haver seção nenhuma — um teste que não pode mais falhar não
   * protege nada. A junção de ambientes repetidos continua testada em
   * pgrCaracteristicas.test.ts, onde a regra de fato mora.
   */
});

describe("coluna GES do inventário", () => {
  it("inventário e plano de ação imprimem só o número do GES (01), numa linha", async () => {
    const acoes = (CTX.acoes as any[]).map((a) => ({ ...a, inventario_item_id: "i1" }));
    const pdf = await render({ ...CTX, acoes, ghesCodigos: { g1: "GES-01" } } as never,
      { qrUrl: "https://exemplo/validar", pdfVersao: 1, comMarca: false });
    const bruto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    // O prefixo não aparece mais em célula nenhuma; nem partido em "-01".
    expect(bruto).not.toContain("(GES-01) Tj");
    expect(bruto).not.toMatch(/\(-01\) Tj/);
    // "01" sai como um texto só — uma vez no inventário e uma no plano.
    const vezes = bruto.split("(01) Tj").length - 1;
    expect(vezes).toBeGreaterThanOrEqual(2);
  }, 30_000);

  it("as 20 colunas continuam somando os 277 mm da folha deitada", () => {
    const ws = [...FONTE.matchAll(/rotulo: "[^"]+", w: (\d+|LARGURA_GES_PDF_MM), align/g)]
      .map((m) => (m[1] === "LARGURA_GES_PDF_MM" ? 9 : Number(m[1])));
    expect(ws).toHaveLength(20);
    expect(ws.reduce((a, b) => a + b, 0)).toBe(277);
  });
});

describe("identificação da empresa", () => {
  it("CNAE e grau de risco digitados no PGR saem no PDF, mesmo sem CNAE no cadastro", async () => {
    const doc = { ...(CTX.doc as object), cnae_principal: "1412603", grau_risco: 3, cnpj_snapshot: null };
    const pdf = await render({ ...CTX, doc } as never, { qrUrl: "https://exemplo/validar", pdfVersao: 1, comMarca: false });
    const bruto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    expect(bruto).toContain("(1412-6/03) Tj");
    expect(bruto).toContain("(11.222.333/0001-44) Tj");
    expect(bruto).toContain("(03 \\(Três\\)) Tj");
    // Campos sem dado não aparecem: nada de linha "Bairro: —".
    expect(bruto).not.toContain("(Bairro) Tj");
    expect(bruto).not.toContain("(Nome Fantasia) Tj");
    expect(bruto).not.toContain("(CEP) Tj");
    // E o que tem dado continua.
    expect(bruto).toContain("(Cidade / UF) Tj");
    expect(bruto).toContain("(Razão Social) Tj");
  }, 30_000);
});

describe("descrição do ambiente no inventário", () => {
  it("setores seguidos com o mesmo ambiente mostram a descrição uma vez só", async () => {
    const amb = "Ambiente ficticio unico para varios setores";
    const setores = ["ADMINISTRATIVO", "COSTURA", "LIMPEZA", "LOJA"];
    const inventario = setores.map((st, k) => ({
      ...(CTX.inventario as any[])[k], ghe_id: `g${k}`, setor: st, descricao_ambiente: amb, setor_id: null,
    }));
    const pdf = await render({ ...CTX, inventario } as never, { qrUrl: "https://x", pdfVersao: 1, comMarca: false });
    const bruto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    expect(bruto.split("(Ambiente ficticio unico").length - 1).toBe(1);
    // Os quatro setores continuam, cada um na sua linha.
    for (const st of setores) expect(bruto).toContain(`(${st}) Tj`);
  }, 30_000);

  it("ambientes diferentes continuam separados", async () => {
    const inventario = ["SETOR A", "SETOR B"].map((st, k) => ({
      ...(CTX.inventario as any[])[k], ghe_id: `g${k}`, setor: st, descricao_ambiente: `Ambiente distinto ${k}`, setor_id: null,
    }));
    const pdf = await render({ ...CTX, inventario } as never, { qrUrl: "https://x", pdfVersao: 1, comMarca: false });
    const bruto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    expect(bruto).toContain("(Ambiente distinto 0) Tj");
    expect(bruto).toContain("(Ambiente distinto 1) Tj");
  }, 30_000);
});

describe("ambiente centralizado na altura", () => {
  it("o texto do ambiente fica no meio da célula, não colado no topo", async () => {
    const amb = "Ambiente ficticio centralizado";
    const inventario = ["A", "B", "C", "D"].map((st, k) => ({
      ...(CTX.inventario as any[])[k], ghe_id: `g${k}`, setor: `SETOR ${st}`, descricao_ambiente: amb, setor_id: null,
    }));
    const pdf = await render({ ...CTX, inventario } as never, { qrUrl: "https://x", pdfVersao: 1, comMarca: false });
    const bruto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    // jsPDF escreve "BT ... x y Td (texto) Tj ET": y em pontos, origem embaixo.
    const yDe = (t: string) => {
      const k = bruto.indexOf(`(${t}) Tj`);
      const bt = bruto.lastIndexOf("BT", k);
      const m = /([\d.]+) ([\d.]+) Td/.exec(bruto.slice(bt, k));
      return m ? Number(m[2]) : NaN;
    };
    // O texto quebra em linhas na coluna estreita: a primeira linha basta.
    const yAmb = yDe("Ambiente ficticio"), yA = yDe("SETOR A"), yD = yDe("SETOR D");
    expect(Number.isFinite(yAmb) && Number.isFinite(yA) && Number.isFinite(yD)).toBe(true);
    // Entre o primeiro e o último setor — e não na altura do primeiro.
    expect(yAmb).toBeLessThan(yA);
    expect(yAmb).toBeGreaterThan(yD);
  }, 30_000);
});
