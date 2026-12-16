// Repositório × Edge Functions publicadas (ALTO-03). Dados fictícios nos testes de leitura.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "fs";
import { join, resolve } from "path";
import { chamadaPeloAgendamento, funcoesChamadas, verifyJwtDoConfig } from "@/lib/funcoesDeBorda";

const RAIZ = process.cwd();
const PASTA_FUNCOES = resolve(RAIZ, "supabase/functions");
const ler = (c: string) => readFileSync(resolve(RAIZ, c), "utf-8");

type Retrato = {
  publicadas: Record<string, { verify_jwt: boolean; sem_pasta?: string }>;
  nao_publicadas: Record<string, string>;
};
const retrato: Retrato = JSON.parse(ler("supabase/funcoes-publicadas.json"));
const config = verifyJwtDoConfig(ler("supabase/config.toml"));
const pastas = readdirSync(PASTA_FUNCOES)
  .filter((n) => !n.startsWith("_") && statSync(join(PASTA_FUNCOES, n)).isDirectory())
  .sort();

function arquivos(dir: string, fim: RegExp): string[] {
  const saida: string[] = [];
  for (const n of readdirSync(dir)) {
    const c = join(dir, n);
    if (statSync(c).isDirectory()) saida.push(...arquivos(c, fim));
    else if (fim.test(n)) saida.push(c);
  }
  return saida;
}

describe("leitura do config.toml", () => {
  it("pega verify_jwt de cada seção de função e ignora comentário", () => {
    const toml = [
      'project_id = "ficticio"',
      "# [functions.comentada]",
      "[functions.alfa]",
      "verify_jwt = false # cron",
      "[functions.beta]",
      "verify_jwt = true",
      "[outra.coisa]",
      "verify_jwt = false",
    ].join("\n");
    expect(verifyJwtDoConfig(toml)).toEqual({ alfa: false, beta: true });
  });
});

describe("funções chamadas pelo código", () => {
  it("acha invoke e endereço /functions/v1/", () => {
    const fonte = `supabase.functions.invoke("criar-x", {}); fetch(url + "/functions/v1/ler-y?id=1"); invoke(variavel)`;
    expect(funcoesChamadas(fonte)).toEqual(["criar-x", "ler-y"]);
  });
  it("reconhece função só de agendamento", () => {
    expect(chamadaPeloAgendamento('req.headers.get("x-chave-backup")')).toBe(true);
    expect(chamadaPeloAgendamento('req.headers.get("Authorization")')).toBe(false);
  });
});

describe("repositório × retrato das publicadas", () => {
  it("toda pasta de função está no retrato, como publicada ou não publicada (uma vez só)", () => {
    for (const p of pastas) {
      const vezes = Number(p in retrato.publicadas) + Number(p in retrato.nao_publicadas);
      expect({ funcao: p, vezes }).toEqual({ funcao: p, vezes: 1 });
    }
  });

  it("toda publicada tem pasta aqui, salvo a exceção documentada", () => {
    for (const [slug, info] of Object.entries(retrato.publicadas)) {
      if (info.sem_pasta) continue;
      expect({ slug, tem_pasta: existsSync(join(PASTA_FUNCOES, slug, "index.ts")) }).toEqual({ slug, tem_pasta: true });
    }
  });

  it("verify_jwt do config.toml bate com o publicado", () => {
    for (const [slug, info] of Object.entries(retrato.publicadas)) {
      if (info.sem_pasta) continue;
      // Sem linha no config.toml o Supabase publica com verify_jwt = true.
      const doConfig = config[slug] ?? true;
      expect({ slug, verify_jwt: doConfig }).toEqual({ slug, verify_jwt: info.verify_jwt });
    }
  });

  it("função chamada só pelo agendamento não exige login no config.toml", () => {
    for (const p of pastas) {
      const fonte = readFileSync(join(PASTA_FUNCOES, p, "index.ts"), "utf-8");
      if (!chamadaPeloAgendamento(fonte)) continue;
      expect({ funcao: p, verify_jwt: config[p] }).toEqual({ funcao: p, verify_jwt: false });
    }
  });

  it("todo endereço chamado pelas telas e pelas migrations existe como pasta", () => {
    const fontes = [
      ...arquivos(resolve(RAIZ, "src"), /\.(ts|tsx)$/).filter((c) => !c.includes(`${join("src", "test")}`)),
      ...arquivos(resolve(RAIZ, "supabase/migrations"), /\.sql$/),
    ];
    const chamadas = new Set(fontes.flatMap((c) => funcoesChamadas(readFileSync(c, "utf-8"))));
    for (const slug of chamadas) {
      expect({ slug, tem_pasta: pastas.includes(slug) }).toEqual({ slug, tem_pasta: true });
    }
  });

  it("chamadas que caem em função não publicada são só as já conhecidas", () => {
    const fontes = [
      ...arquivos(resolve(RAIZ, "src"), /\.(ts|tsx)$/).filter((c) => !c.includes(`${join("src", "test")}`)),
      ...arquivos(resolve(RAIZ, "supabase/migrations"), /\.sql$/),
    ];
    const chamadas = new Set(fontes.flatMap((c) => funcoesChamadas(readFileSync(c, "utf-8"))));
    const quebradas = [...chamadas].filter((s) => !(s in retrato.publicadas)).sort();
    // Lista de pendências do ALTO-03/ALTO-04. Publicou uma? Tire daqui e do
    // "nao_publicadas" do retrato. Apareceu outra? É chamada nova para nada.
    expect(quebradas).toEqual([
      "admin-set-password",
      "alertas-vencimento-sst",
      "analyze-certificate",
      "gdrive-token",
      "nr-chatbot",
      "parse-pcmso",
      "parse-pgr",
    ]);
  });
});
