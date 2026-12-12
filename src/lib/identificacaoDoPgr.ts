/**
 * Identificação da empresa no PGR (PDF e Word): o que foi preenchido na
 * etapa 1 do PGR ("Identificação e vigência") vale por cima do cadastro.
 *
 * O documento lia só o cadastro da empresa. Quem digitou o CNAE 1412603 e o
 * grau de risco na etapa 1 via o PDF sair "CNAE Principal: —", porque o
 * cadastro da empresa estava sem CNAE. O que está no PGR é o que o técnico
 * declarou para ESTE documento; o cadastro fica como reserva.
 */

type DadosDoPgr = {
  unidade_id?: string | null;
  cnpj_snapshot?: string | null;
  cnae_principal?: string | null;
  grau_risco?: number | null;
};

type Empresa = {
  id?: string | null;
  cnpj?: string | null;
  cnae_principal?: string | null;
  grau_risco?: number | null;
};

const preenchido = (v?: string | null) => (v ?? "").trim();

/**
 * A empresa com CNPJ, CNAE principal e grau de risco do PGR por cima.
 *
 * Só se aplica à unidade que o PGR cobre: se o PGR é de uma filial
 * (`unidade_id`) e a empresa passada é outra, nada muda.
 */
export function empresaComDadosDoPgr<E extends Empresa>(empresa: E | undefined | null, pgr: DadosDoPgr): E {
  const base = (empresa ?? {}) as E;
  if (pgr.unidade_id && base.id && base.id !== pgr.unidade_id) return base;
  return {
    ...base,
    cnpj: preenchido(pgr.cnpj_snapshot) || base.cnpj || null,
    cnae_principal: preenchido(pgr.cnae_principal) || base.cnae_principal || null,
    grau_risco: pgr.grau_risco ?? base.grau_risco ?? null,
  };
}

/** CNPJ com pontuação (37.791.119/0001-30). Outro formato fica como está. */
export function formatarCnpj(v?: string | null): string {
  const s = (v ?? "").trim();
  const d = s.replace(/\D/g, "");
  return d.length === 14
    ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : s;
}

/** CNAE com pontuação (1412-6/03). Outro formato fica como está. */
export function formatarCnae(v?: string | null): string {
  const s = (v ?? "").trim();
  const d = s.replace(/\D/g, "");
  return d.length === 7 ? `${d.slice(0, 4)}-${d.slice(4, 5)}/${d.slice(5)}` : s;
}

/**
 * Só as linhas da ficha que têm valor.
 *
 * A ficha de identificação saía com "—" em Nome Fantasia, CNAE secundário,
 * endereço, bairro, cidade e CEP — campos que a empresa não tem (ou que o
 * sistema nem pede). Linha vazia no documento parece descuido; sai só o que
 * está preenchido. A Razão Social fica sempre, para a ficha nunca sumir.
 */
export function linhasPreenchidas(linhas: [string, string][]): [string, string][] {
  return linhas.filter(([rotulo, valor], i) => {
    const v = (valor ?? "").trim();
    return (i === 0 && rotulo === "Razão Social") || (v !== "" && v !== "—" && v !== "-");
  });
}
