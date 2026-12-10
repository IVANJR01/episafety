import { describe, expect, it } from "vitest";
import { gerarFichaEPI, RODAPE_ASSINATURA, ENDERECO_VERIFICACAO, enderecoComEsquema } from "./gerarFichaEPI";

const CODIGO = "fa7f39bb97c459cd63e78345e116191e75f60b8a";
const MM_EM_PONTOS = 72 / 25.4;

function pdf(assinatura: string | null): Uint8Array {
  const doc = gerarFichaEPI({
    empresa: { nome: "EMPRESA", cnpj: null, endereco: null, logo_url: null },
    funcionario: { nome: "FULANO", cargo: null, setor: null, cpf: null, matricula: null, data_admissao: null },
    entregas: [{
      id: "abc", data: "2026-09-09", created_at: "2026-09-09T09:12:07.000Z",
      quantidade: 1, epi_nome: "PROTETOR", epi_ca: "18190", epi_descricao: null,
      epi_validade: null, observacao: null, tipo: "entrega", status: "ativo",
      data_devolucao: null, assinatura_colaborador: assinatura,
    }],
    fotosBase64: new Map(),
    codigosAssinatura: [CODIGO],
  });
  return new Uint8Array(doc.output("arraybuffer"));
}

/**
 * Os trechos de texto desenhados, um por chamada de `doc.text`.
 *
 * Comparar por trecho, e não por substring do arquivo inteiro, porque o
 * bloco da assinatura imprime "09/09/2026 09:12:07" — que contém o formato
 * antigo "09/09/2026 09:12" dentro dele. Um `not.toContain` no texto solto
 * acusaria erro onde não há.
 *
 * O jsPDF não comprime os fluxos por padrão, então os literais ficam
 * legíveis entre parênteses.
 */
function trechosDoPdf(bytes: Uint8Array): string[] {
  const bruto = new TextDecoder("latin1").decode(bytes);
  return (bruto.match(/\((?:\\.|[^\\()])*\)/g) ?? []).map((p) => p.slice(1, -1));
}

/**
 * Os traços desenhados com `doc.line`.
 *
 * As bordas das células saem como retângulos (`re`), então todo operador
 * `l` do arquivo veio de uma chamada de linha — hoje só o separador.
 */
function tracos(bytes: Uint8Array): string[] {
  const bruto = new TextDecoder("latin1").decode(bytes);
  return bruto.match(/[\d.]+ [\d.]+ l/g) ?? [];
}

describe("ficha de EPI — coluna Entrega", () => {
  it("imprime a data da entrega", () => {
    expect(trechosDoPdf(pdf("BIOMETRIA_DIGITAL"))).toContain("09/09/2026");
  });

  it("não imprime a data colada na hora, como era antes", () => {
    expect(trechosDoPdf(pdf("BIOMETRIA_DIGITAL"))).not.toContain("09/09/2026 09:12");
  });

  it("mantém a hora com segundos embaixo da assinatura", () => {
    // A hora não foi banida da ficha: ela continua onde tem valor de prova,
    // ao lado do código que amarra a assinatura àquele registro.
    const t = trechosDoPdf(pdf("BIOMETRIA_DIGITAL"));
    expect(t).toContain(CODIGO);
    expect(t.some((s) => /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/.test(s))).toBe(true);
  });
});

describe("ficha de EPI — rodapé", () => {
  it("não afirma que alguém assinou digitalmente o documento", () => {
    /*
     * O rodapé trazia "Emitido e assinado digitalmente por <empresa> — CNPJ
     * <n>" em toda ficha. A frase saía do mesmo jeito quando o certificado
     * não estava configurado e o PDF descia sem assinatura nenhuma: a
     * própria geração do arquivo acontece antes da etapa de assinar, então
     * o papel afirmava um fato que o arquivo não sustentava.
     *
     * A assinatura, quando existe, se prova sozinha — está dentro do PDF e
     * qualquer validador a lê. Escrever que ela existe não a cria.
     */
    for (const t of trechosDoPdf(pdf("BIOMETRIA_DIGITAL"))) {
      expect(t).not.toMatch(/assinado digitalmente por/i);
    }
  });

  it("diz onde conferir o código impresso", () => {
    // Sem o endereço no papel, o código de 40 caracteres é enfeite: quem
    // recebe a ficha não tem como adivinhar que existe onde digitá-lo.
    const trechos = trechosDoPdf(pdf("BIOMETRIA_DIGITAL"));
    expect(trechos.some((t) => t.includes("SafetySoluções"))).toBe(true);
    expect(trechos).toContain(ENDERECO_VERIFICACAO);
  });

  it("imprime o endereço com https://, não como caminho solto", () => {
    // Sem o esquema o navegador trata "safetysolucoes.com/verificar" como
    // caminho relativo: o Edge foi procurar o arquivo dentro da pasta de
    // downloads e devolveu ERR_FILE_NOT_FOUND.
    expect(ENDERECO_VERIFICACAO).toMatch(/^https:\/\//);
    expect(trechosDoPdf(pdf("BIOMETRIA_DIGITAL"))).toContain(ENDERECO_VERIFICACAO);
  });

  it("deixa o endereço clicável no PDF", () => {
    // Anotação de link, não só texto: assim o leitor de PDF abre no clique
    // e ninguém precisa selecionar e colar corretamente.
    const bruto = new TextDecoder("latin1").decode(pdf("BIOMETRIA_DIGITAL"));
    expect(bruto).toContain("/URI");
    expect(bruto).toContain(ENDERECO_VERIFICACAO);
  });
});

describe("ficha de EPI — separador da assinatura", () => {
  it("desenha um traço quando há assinatura", () => {
    expect(tracos(pdf("BIOMETRIA_DIGITAL"))).toHaveLength(1);
  });

  it("não desenha traço nenhum sem assinatura", () => {
    // Numa célula vazia, um separador sugeriria que existe registro de uma
    // assinatura que não foi colhida.
    expect(tracos(pdf(null))).toHaveLength(0);
  });

  it("atravessa a coluna Assinatura de ponta a ponta", () => {
    // A coluna vai de 222 mm a 282 mm: margem de 15 mm mais as seis colunas
    // anteriores (32+24+16+78+24+33).
    const fim = 282 * MM_EM_PONTOS;
    const [traco] = tracos(pdf("BIOMETRIA_DIGITAL"));
    expect(Number(traco.split(" ")[0])).toBeCloseTo(fim, 1);
  });
});

describe("enderecoComEsquema", () => {
  it("acrescenta https:// quando falta", () => {
    expect(enderecoComEsquema("safetysolucoes.com/verificar")).toBe("https://safetysolucoes.com/verificar");
  });

  it("respeita o que já tem esquema", () => {
    expect(enderecoComEsquema("https://outro.com/v")).toBe("https://outro.com/v");
    expect(enderecoComEsquema("http://interno.local/v")).toBe("http://interno.local/v");
  });

  it("ignora espaços em volta", () => {
    expect(enderecoComEsquema("  safetysolucoes.com/verificar  ")).toBe("https://safetysolucoes.com/verificar");
  });

  it("não inventa endereço a partir de vazio", () => {
    expect(enderecoComEsquema("")).toBe("");
    expect(enderecoComEsquema("   ")).toBe("");
  });
});

describe("RODAPE_ASSINATURA — geometria do rodapé da célula", () => {
  it("põe o separador entre o código e a data", () => {
    // As alturas são medidas para cima a partir do fim da linha: quanto
    // maior o número, mais alto na célula.
    expect(RODAPE_ASSINATURA.codigo).toBeGreaterThan(RODAPE_ASSINATURA.separador);
    expect(RODAPE_ASSINATURA.separador).toBeGreaterThan(RODAPE_ASSINATURA.data);
  });

  it("deixa folga para o texto dos dois lados", () => {
    // O código é 4,5 pt e desce ~0,35 mm abaixo da linha de base.
    expect(RODAPE_ASSINATURA.codigo - RODAPE_ASSINATURA.separador).toBeGreaterThanOrEqual(0.8);
    // A data é 5 pt e sobe ~1,3 mm acima da linha de base.
    expect(RODAPE_ASSINATURA.separador - RODAPE_ASSINATURA.data).toBeGreaterThanOrEqual(1.6);
  });
});

describe("ficha de EPI — histórico importado do sistema anterior", () => {
  const gerar = (assinatura: string | null, codigo: string | null) => {
    const doc = gerarFichaEPI({
      empresa: { nome: "EMPRESA", cnpj: null, endereco: null, logo_url: null },
      funcionario: { nome: "FULANO", cargo: null, setor: null, cpf: null, matricula: null, data_admissao: null },
      entregas: [{
        id: "imp", data: "2022-05-03", created_at: "2022-05-03T15:00:00.000Z",
        quantidade: 1, epi_nome: "LUVA", epi_ca: "12345", epi_descricao: null,
        epi_validade: null, observacao: null, tipo: "entrega", status: "ativo",
        data_devolucao: null, assinatura_colaborador: assinatura, importada: true,
      }],
      fotosBase64: new Map(),
      codigosAssinatura: [codigo],
    });
    return trechosDoPdf(new Uint8Array(doc.output("arraybuffer")));
  };

  it("sem assinatura no sistema anterior não aparece como PENDENTE", () => {
    const t = gerar(null, null);
    expect(t).toContain("SEM ASSINATURA");
    expect(t).toContain("no sistema anterior");
    expect(t).not.toContain("PENDENTE");
  });

  it("assinatura guardada como arquivo, sem a imagem em mãos: diz que está assinado, não deixa caixa vazia", () => {
    const t = gerar("arquivo:assinaturas-entregas/e1/x.jpg", "ASSINADO NO SISTEMA ANTERIOR");
    expect(t).toContain("ASSINADO");
    expect(t).toContain("ASSINADO NO SISTEMA ANTERIOR");
    expect(t).not.toContain("PENDENTE");
  });
});

describe("ficha de EPI — numeração das páginas", () => {
  function fichaCom(n: number) {
    return gerarFichaEPI({
      empresa: { nome: "EMPRESA", cnpj: null, endereco: null, logo_url: null },
      funcionario: { nome: "FULANO", cargo: null, setor: null, cpf: null, matricula: null, data_admissao: null },
      entregas: Array.from({ length: n }, (_, i) => ({
        id: `e${i}`, data: "2026-09-09", created_at: "2026-09-09T09:12:07.000Z",
        quantidade: 1, epi_nome: "PROTETOR", epi_ca: "18190", epi_descricao: null,
        epi_validade: null, observacao: null, tipo: "entrega", status: "ativo",
        data_devolucao: null, assinatura_colaborador: null,
      })),
      fotosBase64: new Map(),
      codigosAssinatura: [],
    });
  }

  it("o total impresso é o número real de páginas", () => {
    // Caso real: 25 entregas saíam em 5 páginas marcadas "de 9".
    for (const n of [1, 5, 6, 25, 60]) {
      const doc = fichaCom(n);
      const total = doc.getNumberOfPages();
      const trechos = trechosDoPdf(new Uint8Array(doc.output("arraybuffer")));
      const marcas = trechos.filter((t) => t.startsWith("Pág. "));
      expect(marcas, `${n} entregas`).toEqual(Array.from({ length: total }, (_, i) => `Pág. ${i + 1} de ${total}`));
    }
  });
});

describe("ficha de EPI — saldo da entrega com baixa parcial (movimentação de EPI)", () => {
  const ficha = (em_posse: number | null) => trechosDoPdf(new Uint8Array(gerarFichaEPI({
    empresa: { nome: "EMPRESA", cnpj: null, endereco: null, logo_url: null },
    funcionario: { nome: "FULANO", cargo: null, setor: null, cpf: null, matricula: null, data_admissao: null },
    entregas: [{
      id: "abc", data: "2026-09-09", created_at: "2026-09-09T09:12:07.000Z",
      quantidade: 2, em_posse, epi_nome: "BOTINA", epi_ca: "18190", epi_descricao: null,
      epi_validade: null, observacao: null, tipo: "entrega", status: "ativo",
      data_devolucao: null, assinatura_colaborador: "BIOMETRIA_DIGITAL",
    }],
    fotosBase64: new Map(),
    codigosAssinatura: [CODIGO],
  }).output("arraybuffer")));

  it("entrega de 2 com 1 já perdida: imprime 2 e, embaixo, o saldo (1 c/ ele)", () => {
    const t = ficha(1);
    expect(t).toContain("2");
    expect(t).toContain("1 c/ ele");
  });

  it("sem baixa parcial, a coluna fica como sempre (só a quantidade)", () => {
    expect(ficha(null).some((s) => s.includes("c/ ele"))).toBe(false);
    expect(ficha(2).some((s) => s.includes("c/ ele"))).toBe(false);
  });
});
