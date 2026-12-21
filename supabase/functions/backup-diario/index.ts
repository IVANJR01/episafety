/**
 * Backup diário de TUDO para uma pasta privada do Storage (backups-sistema).
 *
 * Modos (corpo JSON `{ modo }`):
 *  - "completo": todas as tabelas do esquema public + contas de usuário
 *    (sem senha), um arquivo .json.gz (compactado) por tabela, um resumo.json, limpeza dos
 *    dias com mais de 30 dias, e depois a cópia dos arquivos;
 *  - "arquivos": só continua a cópia espelho dos arquivos (lote limitado
 *    por tempo e tamanho; o que sobrar vai na próxima execução);
 *  - "drive": manda para o Google Drive do dono (se estiver conectado) o
 *    backup de cada dia num arquivo só e o espelho dos arquivos; apaga do
 *    Drive os dias com mais de 30 dias;
 *  - "links": para a tela de Backups — os dias guardados e, do dia pedido,
 *    os links de download (1 hora). O .zip é montado no navegador.
 *
 * Por que sem .zip aqui: no plano gratuito cada execução tem ~2 s de
 * processador. Ler as tabelas como objetos e compactar estourava esse
 * limite (WORKER_RESOURCE_LIMIT). Agora o texto que a API devolve vai
 * direto para o arquivo, sem ser interpretado nem compactado.
 *
 * Quem pode chamar: o agendamento (cabeçalho x-chave-backup, conferido com
 * o Vault) ou um super admin logado. Ninguém mais.
 *
 * Detalhes em supabase/migrations/20261124120000_backup_diario.sql.
 */
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { resolveCors } from "../_shared/cors.ts";
import { NOME_DA_PASTA, apagar, enviarArquivo, garantirPasta, lerSegredos, tokenDeAcesso } from "../_shared/googleDrive.ts";

const PASTA = "backups-sistema";
const DIAS_GUARDADOS = 30;
/** A função tem tempo máximo de execução; para antes, com folga. */
const TEMPO_MAX_MS = 110_000;
const BYTES_MAX_POR_EXECUCAO = 80 * 1024 * 1024;
const LINHAS_POR_PAGINA = 1000;
const ARQUIVOS_EM_PARALELO = 12;

const json = (cors: Record<string, string>, corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

/** Data de hoje em Brasília (o backup das 03:00 é "de hoje", não de ontem em UTC). */
function hojeBrasilia(): string {
  return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
}

async function autorizado(req: Request, admin: SupabaseClient): Promise<boolean> {
  const chave = req.headers.get("x-chave-backup");
  if (chave) {
    const { data } = await admin.rpc("backup_chave_confere", { chave });
    return data === true;
  }
  const auth = req.headers.get("Authorization");
  if (!auth) return false;
  const usuario = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: u } = await usuario.auth.getUser();
  if (!u?.user) return false;
  const { data: ehAdmin } = await admin.rpc("is_super_admin", { _user_id: u.user.id });
  return ehAdmin === true;
}

const enc = new TextEncoder();

/*
 * Compactação gzip nativa (CompressionStream roda em código nativo, não no
 * JavaScript — não estoura o limite de processador que derrubou o zip).
 * Sem ela cada dia ocupava ~35 MB (só o audit_log, 25 MB): 30 dias passavam
 * de 1 GB, o limite do armazenamento. Compactado fica em poucos MB por dia.
 */
async function gzip(texto: string): Promise<Uint8Array> {
  const fluxo = new Blob([texto]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}
async function textoDoArquivo(blob: Blob, nome: string): Promise<string> {
  if (!nome.endsWith(".gz")) return await blob.text();
  return await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

/**
 * A tabela inteira, como o TEXTO JSON que a API devolve, em páginas de
 * 1000 linhas. As páginas são emendadas como texto ("[a,b]" + "[c]" →
 * "[a,b,c]"), sem interpretar nada — é isso que cabe no limite de
 * processador.
 */
async function lerTabelaComoTexto(tabela: string): Promise<{ texto: string; linhas: number }> {
  const url = Deno.env.get("SUPABASE_URL")!;
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const partes: string[] = [];
  let total = -1;
  let comOrdem = true;
  for (let de = 0; ; de += LINHAS_POR_PAGINA) {
    const pedir = () => fetch(`${url}/rest/v1/${encodeURIComponent(tabela)}?select=*${comOrdem ? "&order=id" : ""}`, {
      headers: {
        apikey: chave, Authorization: `Bearer ${chave}`,
        "Range-Unit": "items", Range: `${de}-${de + LINHAS_POR_PAGINA - 1}`,
        Prefer: "count=exact",
      },
    });
    let r = await pedir();
    // Tabela sem coluna id: vai sem ordem.
    if (r.status === 400 && comOrdem) { await r.text(); comOrdem = false; r = await pedir(); }
    if (!r.ok && r.status !== 206 && r.status !== 416) throw new Error(`${tabela}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    if (r.status === 416) { await r.text(); break; } // pediu além do fim
    const total_ = r.headers.get("content-range")?.split("/")[1];
    if (total_ && total_ !== "*") total = Number(total_);
    const t = (await r.text()).trim();
    const miolo = t.slice(1, -1).trim(); // tira os colchetes
    if (miolo) partes.push(miolo);
    if (total >= 0 ? de + LINHAS_POR_PAGINA >= total : !miolo) break;
  }
  return { texto: `[${partes.join(",")}]`, linhas: Math.max(total, 0) };
}

async function backupDasTabelas(admin: SupabaseClient, dia: string, inicio: number) {
  const { data: tabelas, error } = await admin.rpc("backup_listar_tabelas");
  if (error) throw new Error(`listar tabelas: ${error.message}`);
  const base = `diario/${dia}`;
  const contagem: Record<string, number> = {};
  const falhas: Record<string, string> = {};
  let linhas = 0;
  for (const t of (tabelas as string[]) || []) {
    if (Date.now() - inicio > TEMPO_MAX_MS) { falhas[t] = "sem tempo nesta execução"; continue; }
    try {
      const { texto, linhas: n } = await lerTabelaComoTexto(t);
      const up = await admin.storage.from(PASTA).upload(`${base}/tabelas/${t}.json.gz`, await gzip(texto), {
        contentType: "application/gzip", upsert: true,
      });
      if (up.error) throw new Error(up.error.message);
      // Refeito no mesmo dia por uma versão anterior: some o .json sem compactar.
      await admin.storage.from(PASTA).remove([`${base}/tabelas/${t}.json`]).catch(() => {});
      contagem[t] = n;
      linhas += n;
    } catch (e) {
      falhas[t] = (e as Error).message;
    }
  }
  const { data: usuarios, error: eu } = await admin.rpc("backup_usuarios");
  if (eu) falhas["(usuários)"] = eu.message;
  else await admin.storage.from(PASTA).upload(`${base}/usuarios.json`, enc.encode(JSON.stringify(usuarios)), {
    contentType: "application/json", upsert: true,
  });

  const resumo = {
    gerado_em: new Date().toISOString(),
    dia,
    tabelas: contagem,
    usuarios: Array.isArray(usuarios) ? usuarios.length : 0,
    total_linhas: linhas,
    falhas,
    como_restaurar: "Cada arquivo em tabelas/ é a tabela inteira em JSON (lista de linhas). " +
      "Arquivos (PDFs, fotos) ficam em arquivos/ na mesma pasta privada.",
  };
  await admin.storage.from(PASTA).upload(`${base}/resumo.json`, enc.encode(JSON.stringify(resumo, null, 2)), {
    contentType: "application/json", upsert: true,
  });
  return { pasta: base, tabelas: Object.keys(contagem).length, linhas, falhas };
}

/** Apaga os dias com mais de DIAS_GUARDADOS. A cópia dos arquivos não é apagada. */
async function limparDiasAntigos(admin: SupabaseClient, hoje: string) {
  const { data: dias } = await admin.rpc("backup_pastas_diarias");
  const limite = new Date(Date.parse(`${hoje}T00:00:00Z`) - DIAS_GUARDADOS * 86400_000).toISOString().slice(0, 10);
  const apagados: string[] = [];
  for (const d of (dias as string[]) || []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d >= limite) continue;
    const [{ data: raiz }, { data: tabs }] = await Promise.all([
      admin.storage.from(PASTA).list(`diario/${d}`, { limit: 100 }),
      admin.storage.from(PASTA).list(`diario/${d}/tabelas`, { limit: 1000 }),
    ]);
    const caminhos = [
      ...(raiz || []).filter((i) => i.id).map((i) => `diario/${d}/${i.name}`),
      ...(tabs || []).map((i) => `diario/${d}/tabelas/${i.name}`),
    ];
    if (caminhos.length) await admin.storage.from(PASTA).remove(caminhos);
    apagados.push(d);
  }
  return apagados;
}

/**
 * Compacta os dias guardados antes da compactação existir (.json → .json.gz).
 * Retomável: cada execução faz o que cabe no tempo e para.
 */
async function compactarDiasAntigos(admin: SupabaseClient, inicio: number) {
  const { data: dias } = await admin.rpc("backup_pastas_diarias");
  let arquivos = 0, antes = 0, depois = 0;
  const erros: string[] = [];
  for (const d of ((dias as string[]) || []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort()) {
    const { data: tabs } = await admin.storage.from(PASTA).list(`diario/${d}/tabelas`, { limit: 1000 });
    for (const t of (tabs || []).filter((x) => x.name.endsWith(".json"))) {
      if (Date.now() - inicio > TEMPO_MAX_MS) return { arquivos, antes, depois, terminou: false, erros };
      const c = `diario/${d}/tabelas/${t.name}`;
      try {
        const b = await admin.storage.from(PASTA).download(c);
        if (b.error || !b.data) throw new Error(b.error?.message || "não baixou");
        const texto = await b.data.text();
        const gz = await gzip(texto);
        const up = await admin.storage.from(PASTA).upload(`${c}.gz`, gz, { contentType: "application/gzip", upsert: true });
        if (up.error) throw new Error(up.error.message);
        await admin.storage.from(PASTA).remove([c]);
        arquivos++; antes += b.data.size; depois += gz.length;
      } catch (e) {
        erros.push(`${c}: ${(e as Error).message}`);
      }
    }
  }
  return { arquivos, antes, depois, terminou: true, erros: erros.slice(0, 20) };
}

/**
 * Lê uma função do banco que devolve lista, de página em página.
 *
 * Sem isso a API corta a resposta e a cópia enxerga só o começo da lista:
 * com 7 mil arquivos na origem ela via os mesmos 1.000 de sempre, concluía
 * que não havia pendente e parava. Foi o que deixou 6 mil assinaturas de EPI
 * sem cópia de segurança entre 09/12/2026 e 21/12/2026.
 */
async function listaInteira<T>(admin: SupabaseClient, funcao: string, ordem: string): Promise<T[]> {
  const tudo: T[] = [];
  for (let de = 0; ; de += LINHAS_POR_PAGINA) {
    const { data, error } = await admin.rpc(funcao)
      .order(ordem).range(de, de + LINHAS_POR_PAGINA - 1);
    if (error) throw new Error(`${funcao}: ${error.message}`);
    const pagina = (data as T[]) || [];
    tudo.push(...pagina);
    if (pagina.length < LINHAS_POR_PAGINA) return tudo;
  }
}

/** Copia para arquivos/<pasta>/<nome> o que é novo ou mudou desde a última cópia. */
async function copiarArquivos(admin: SupabaseClient, inicio: number) {
  const [origem, copiados] = await Promise.all([
    listaInteira<{ pasta: string; nome: string; atualizado_em: string }>(admin, "backup_listar_arquivos", "nome"),
    listaInteira<{ caminho: string; atualizado_em: string }>(admin, "backup_arquivos_ja_copiados", "caminho"),
  ]);
  const jaTem = new Map(copiados.map((c) => [c.caminho, c.atualizado_em]));
  const pendentes = origem.filter((o) => {
    const c = jaTem.get(`arquivos/${o.pasta}/${o.nome}`);
    return !c || Date.parse(c) < Date.parse(o.atualizado_em);
  });
  let copiadosAgora = 0, bytes = 0;
  const erros: string[] = [];
  // Cada arquivo é pequeno (assinatura de EPI tem ~15 kB): o tempo vai quase
  // todo em ida e volta de rede, não em dado. Copiar de ARQUIVOS_EM_PARALELO
  // em paralelo tira a cópia de ~120 arquivos por execução para milhares.
  for (let i = 0; i < pendentes.length; i += ARQUIVOS_EM_PARALELO) {
    if (Date.now() - inicio > TEMPO_MAX_MS || bytes > BYTES_MAX_POR_EXECUCAO) break;
    const lote = pendentes.slice(i, i + ARQUIVOS_EM_PARALELO);
    const feitos = await Promise.all(lote.map(async (o) => {
      const baixado = await admin.storage.from(o.pasta).download(o.nome);
      if (baixado.error || !baixado.data) return { erro: `${o.pasta}/${o.nome}: ${baixado.error?.message}`, bytes: 0 };
      const conteudo = new Uint8Array(await baixado.data.arrayBuffer());
      const up = await admin.storage.from(PASTA).upload(`arquivos/${o.pasta}/${o.nome}`, conteudo, {
        contentType: baixado.data.type || "application/octet-stream", upsert: true,
      });
      if (up.error) return { erro: `${o.pasta}/${o.nome}: ${up.error.message}`, bytes: 0 };
      return { erro: null, bytes: conteudo.length };
    }));
    for (const f of feitos) {
      if (f.erro) erros.push(f.erro);
      else { copiadosAgora++; bytes += f.bytes; }
    }
  }
  return { copiados: copiadosAgora, pendentes: pendentes.length - copiadosAgora, bytes, erros: erros.slice(0, 20) };
}

/**
 * Envia ao Google Drive o que ainda não está lá. Cada dia vira UM arquivo
 * backup-AAAA-MM-DD.json, montado emendando os textos já guardados (sem
 * interpretar nada — mesmo motivo do limite de processador). Os arquivos
 * vão para arquivos/<pasta>/, com "/" do nome trocado por "__".
 */
async function enviarAoDrive(admin: SupabaseClient, inicio: number) {
  const segredos = await lerSegredos(admin);
  if (!segredos.refresh_token) return { conectado: false, dias: 0, arquivos: 0, pendentes: 0, erros: [] as string[] };
  const token = await tokenDeAcesso(segredos);
  const { data: cfg } = await admin.from("backup_drive_config").select("*").eq("id", true).single();
  const raiz = cfg?.pasta_id || await garantirPasta(token, NOME_DA_PASTA);
  const pastaDias = cfg?.pasta_diario_id || await garantirPasta(token, "diario", raiz);
  const pastaArq = cfg?.pasta_arquivos_id || await garantirPasta(token, "arquivos", raiz);
  if (!cfg?.pasta_id || !cfg?.pasta_diario_id || !cfg?.pasta_arquivos_id) {
    await admin.from("backup_drive_config").update({ pasta_id: raiz, pasta_diario_id: pastaDias, pasta_arquivos_id: pastaArq }).eq("id", true);
  }
  const { data: enviadosRows } = await admin.from("backup_drive_enviados").select("*");
  const enviados = new Map<string, { drive_id: string; atualizado_em: string }>(
    (enviadosRows || []).map((r: any) => [r.caminho, r]),
  );
  const erros: string[] = [];
  let dias = 0, arquivos = 0;
  const marcar = (caminho: string, drive_id: string, atualizado_em: string) =>
    admin.from("backup_drive_enviados").upsert({ caminho, drive_id, atualizado_em });

  // Dias: o que falta, e o de hoje de novo se foi refeito depois do envio.
  const { data: listaDias } = await admin.rpc("backup_pastas_diarias");
  for (const d of ((listaDias as string[]) || []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort()) {
    if (Date.now() - inicio > TEMPO_MAX_MS) break;
    const { data: raizDia } = await admin.storage.from(PASTA).list(`diario/${d}`, { limit: 100 });
    const resumoObj = (raizDia || []).find((i) => i.name === "resumo.json");
    if (!resumoObj) continue;
    const feitoEm = resumoObj.updated_at || resumoObj.created_at || "";
    const ja = enviados.get(`dia:${d}`);
    if (ja && Date.parse(ja.atualizado_em) >= Date.parse(feitoEm)) continue;
    try {
      const texto = async (c: string) => {
        const r = await admin.storage.from(PASTA).download(c);
        if (r.error || !r.data) throw new Error(`${c}: ${r.error?.message}`);
        return (await textoDoArquivo(r.data, c)).trim();
      };
      const { data: tabs } = await admin.storage.from(PASTA).list(`diario/${d}/tabelas`, { limit: 1000 });
      const partes: string[] = [];
      // Dias antigos têm .json; os novos, .json.gz. Se houver os dois, vale o .gz.
      const vistos = new Set<string>();
      const ordenados = [...(tabs || [])].sort((a, b) => Number(b.name.endsWith(".gz")) - Number(a.name.endsWith(".gz")));
      for (const t of ordenados) {
        const nomeTabela = t.name.replace(/\.json(\.gz)?$/, "");
        if (vistos.has(nomeTabela)) continue;
        vistos.add(nomeTabela);
        partes.push(`${JSON.stringify(nomeTabela)}:${await texto(`diario/${d}/tabelas/${t.name}`)}`);
      }
      let usuarios = "[]";
      try { usuarios = await texto(`diario/${d}/usuarios.json`); } catch { /* dia sem usuários */ }
      const corpo = `{"dia":${JSON.stringify(d)},"resumo":${await texto(`diario/${d}/resumo.json`)},` +
        `"usuarios":${usuarios},"tabelas":{${partes.join(",")}}}`;
      const id = await enviarArquivo(token, pastaDias, `backup-${d}.json.gz`, await gzip(corpo), "application/gzip", ja?.drive_id);
      await marcar(`dia:${d}`, id, new Date().toISOString());
      dias++;
    } catch (e) {
      erros.push(`dia ${d}: ${(e as Error).message}`);
    }
  }

  // Dias com mais de DIAS_GUARDADOS saem do Drive também.
  const limite = new Date(Date.now() - DIAS_GUARDADOS * 86400_000).toISOString().slice(0, 10);
  for (const [caminho, r] of enviados) {
    if (caminho.startsWith("dia:") && caminho.slice(4) < limite) {
      await apagar(token, r.drive_id);
      await admin.from("backup_drive_enviados").delete().eq("caminho", caminho);
    }
  }

  // Arquivos: novos ou alterados desde o último envio.
  const { data: origem } = await admin.rpc("backup_listar_arquivos");
  const pendentes = ((origem as any[]) || []).filter((o) => {
    const ja = enviados.get(`arq:${o.pasta}/${o.nome}`);
    return !ja || Date.parse(ja.atualizado_em) < Date.parse(o.atualizado_em);
  });
  const subpastas = new Map<string, string>();
  let bytes = 0;
  for (const o of pendentes) {
    if (Date.now() - inicio > TEMPO_MAX_MS || bytes > BYTES_MAX_POR_EXECUCAO) break;
    try {
      if (!subpastas.has(o.pasta)) subpastas.set(o.pasta, await garantirPasta(token, o.pasta, pastaArq));
      const b = await admin.storage.from(o.pasta).download(o.nome);
      if (b.error || !b.data) throw new Error(b.error?.message || "não baixou");
      const conteudo = new Uint8Array(await b.data.arrayBuffer());
      const ja = enviados.get(`arq:${o.pasta}/${o.nome}`);
      const id = await enviarArquivo(token, subpastas.get(o.pasta)!, o.nome.replace(/\//g, "__"), conteudo,
        b.data.type || "application/octet-stream", ja?.drive_id);
      await marcar(`arq:${o.pasta}/${o.nome}`, id, o.atualizado_em);
      arquivos++;
      bytes += conteudo.length;
    } catch (e) {
      erros.push(`${o.pasta}/${o.nome}: ${(e as Error).message}`);
    }
  }
  await admin.from("backup_drive_config").update({
    ultimo_envio_em: new Date().toISOString(), ultimo_erro: erros[0] ?? null,
  }).eq("id", true);
  return { conectado: true, dias, arquivos, pendentes: pendentes.length - arquivos, bytes, erros: erros.slice(0, 20) };
}

/** Os dias guardados; com `dia`, os links de download de cada arquivo daquele dia. */
async function links(admin: SupabaseClient, dia?: string) {
  const { data: dias } = await admin.rpc("backup_pastas_diarias");
  const lista = ((dias as string[]) || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse();
  if (!dia || !lista.includes(dia)) return { dias: lista };
  const { data: tabs } = await admin.storage.from(PASTA).list(`diario/${dia}/tabelas`, { limit: 1000 });
  const caminhos = [
    `diario/${dia}/resumo.json`, `diario/${dia}/usuarios.json`,
    ...(tabs || []).map((t) => `diario/${dia}/tabelas/${t.name}`),
  ];
  const { data } = await admin.storage.from(PASTA).createSignedUrls(caminhos, 3600);
  return {
    dias: lista,
    arquivos: (data || []).filter((x) => x.signedUrl).map((x) => ({
      nome: (x.path || "").replace(`diario/${dia}/`, ""), url: x.signedUrl,
    })),
  };
}

Deno.serve(async (req) => {
  const cors = resolveCors(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  if (!(await autorizado(req, admin))) return json(cors, { error: "Não autorizado" }, 401);

  let modo = "completo";
  let diaPedido: string | undefined;
  try { const b = await req.json(); modo = b?.modo || "completo"; diaPedido = b?.dia; } catch { /* sem corpo */ }

  if (modo === "links") return json(cors, await links(admin, diaPedido));
  if (modo === "compactar") return json(cors, { ok: true, ...(await compactarDiasAntigos(admin, Date.now())) });

  const inicio = Date.now();
  if (modo === "drive") {
    try {
      const r = await enviarAoDrive(admin, inicio);
      if (r.conectado && (r.dias || r.arquivos || r.erros.length)) {
        await admin.from("backup_execucoes").insert({
          modo: "drive", status: r.erros.length ? "parcial" : "ok", terminado_em: new Date().toISOString(),
          arquivos_copiados: r.arquivos, arquivos_pendentes: r.pendentes, bytes_copiados: r.bytes ?? 0,
          detalhes: { dias_enviados: r.dias, erros: r.erros },
        });
      }
      return json(cors, { ok: true, ...r });
    } catch (e) {
      const erro = (e as Error).message;
      await admin.from("backup_drive_config").update({ ultimo_erro: erro }).eq("id", true);
      await admin.from("backup_execucoes").insert({ modo: "drive", status: "erro", terminado_em: new Date().toISOString(), erro });
      return json(cors, { ok: false, erro }, 500);
    }
  }
  const { data: exec } = await admin.from("backup_execucoes").insert({ modo }).select("id").single();
  const registrar = (campos: Record<string, unknown>) =>
    exec?.id ? admin.from("backup_execucoes").update(campos).eq("id", exec.id) : Promise.resolve();

  try {
    const dia = hojeBrasilia();
    let tabelas: Awaited<ReturnType<typeof backupDasTabelas>> | null = null;
    let limpos: string[] = [];
    if (modo === "completo") {
      tabelas = await backupDasTabelas(admin, dia, inicio);
      limpos = await limparDiasAntigos(admin, dia);
    }
    const arquivos = await copiarArquivos(admin, inicio);
    const falhou = (tabelas && Object.keys(tabelas.falhas).length > 0) || arquivos.erros.length > 0;
    const resultado = {
      terminado_em: new Date().toISOString(),
      status: falhou ? "parcial" : "ok",
      pasta: tabelas?.pasta ?? null,
      tabelas: tabelas?.tabelas ?? null,
      linhas: tabelas?.linhas ?? null,
      arquivos_copiados: arquivos.copiados,
      arquivos_pendentes: arquivos.pendentes,
      bytes_copiados: arquivos.bytes,
      detalhes: { falhas_tabelas: tabelas?.falhas ?? {}, erros_arquivos: arquivos.erros, dias_apagados: limpos },
    };
    await registrar(resultado);
    return json(cors, { ok: true, ...resultado });
  } catch (e) {
    const erro = (e as Error).message;
    await registrar({ terminado_em: new Date().toISOString(), status: "erro", erro });
    return json(cors, { ok: false, erro }, 500);
  }
});
