#!/usr/bin/env python3
"""Gera os arquivos do Bloco 4 (A3) a partir de politicas_afetadas.txt.

Saídas (todas texto puro, revisáveis):
  supabase/pendentes/BLOCO4{A..E}_*.sql          migration de cada etapa
  supabase/pendentes/BLOCO4{A..E}_ROLLBACK.sql   desfazer de cada etapa
  supabase/tests/homologacao/bloco4_politicas.sql  as 163 políticas de produção
                                                   (147 afetadas + 16 vizinhas)
Uso: python3 -I supabase/tests/bloco4/gerar_bloco4.py
"""
import os

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SPEC = os.path.join(RAIZ, "supabase", "tests", "bloco4", "politicas_afetadas.txt")

U = "auth.uid()"
ANTES = {
    "P1": "(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))",
    "P2": "(is_super_admin(auth.uid()) OR is_principal(auth.uid()))",
    "P3": "((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))",
    "P4": "((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))",
    "G1": "((empresa_id IS NULL) AND is_principal(auth.uid()))",
}
# Texto novo, já no formato em que o Postgres devolve em pg_policies.
DEPOIS = {
    "P1": "(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))",
    "P2": "(is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)))",
    "P2_CATALOGO": "is_super_admin(auth.uid())",
    "P3": "((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))",
    "P4": "((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))",
    "G1": "((empresa_id IS NULL) AND is_super_admin(auth.uid()))",
}

UL_CONF = ("(EXISTS ( SELECT 1\n   FROM usuarios_liberados ul\n"
           "  WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true))))")
CONF_ANTES = ("(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR " + UL_CONF + ")")
CONF_DEPOIS = ("(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR " + UL_CONF + ")")
ITEM_ANTES = ("(EXISTS ( SELECT 1\n   FROM conferencias_estoque c\n"
              "  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1\n"
              "           FROM usuarios_liberados ul\n"
              "          WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true))))))))")
ITEM_DEPOIS = ITEM_ANTES.replace("is_principal(auth.uid()) OR ", "")
HIST_ANTES = ("(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1\n"
              "   FROM usuarios_liberados ul\n"
              "  WHERE ((lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.contrato_id = historico_inventario.contrato_id) AND (ul.ativo = true)))))")
HIST_DEPOIS = HIST_ANTES.replace("is_principal(auth.uid()) OR ", "")
CATSEL_ANTES = ("(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR "
                "(funcionario_id IN ( SELECT get_my_funcionario_ids() AS get_my_funcionario_ids)))")
CATSEL_DEPOIS = CATSEL_ANTES.replace("is_principal(auth.uid()) OR ", "")
ESPECIAIS = {  # (tabela, política) -> (antes, depois)
    ("conferencias_estoque", "Users can insert conferences"): (CONF_ANTES, CONF_DEPOIS),
    ("conferencias_estoque", "Users can update conferences"): (CONF_ANTES, CONF_DEPOIS),
    ("conferencias_estoque", "Users can view conferences in their company tree"): (CONF_ANTES, CONF_DEPOIS),
    ("conferencia_itens", "Users can insert conference items"): (ITEM_ANTES, ITEM_DEPOIS),
    ("conferencia_itens", "Users can update conference items"): (ITEM_ANTES, ITEM_DEPOIS),
    ("conferencia_itens", "Users can view conference items"): (ITEM_ANTES, ITEM_DEPOIS),
    ("historico_inventario", "Users can view inventory history"): (HIST_ANTES, HIST_DEPOIS),
    ("cat_comunicacoes", "cat_select_scope"): (CATSEL_ANTES, CATSEL_DEPOIS),
}

# As 16 políticas das mesmas tabelas que não citam is_principal (ficam iguais).
VIZINHAS = [
    ("cat_agentes_causadores", "cat_age_select_auth", "SELECT", "authenticated", "true", None),
    ("cat_naturezas_lesao", "cat_nat_select_auth", "SELECT", "authenticated", "true", None),
    ("cat_partes_atingidas", "cat_par_select_auth", "SELECT", "authenticated", "true", None),
    ("cat_situacoes_geradoras", "cat_sit_select_auth", "SELECT", "authenticated", "true", None),
    ("cat_historico", "cat_hist_no_delete", "DELETE", "authenticated", "false", None),
    ("cat_historico", "cat_hist_no_update", "UPDATE", "authenticated", "false", "false"),
    ("cursos_documentos", "Principal delete cursos_documentos company tree", "DELETE", "authenticated", "(is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))", None),
    ("cursos_documentos", "Principal insert cursos_documentos company tree", "INSERT", "authenticated", None, "(is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))"),
    ("cursos_documentos", "Principal read cursos_documentos company tree", "SELECT", "authenticated", "(is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))", None),
    ("cursos_documentos", "Principal update cursos_documentos company tree", "UPDATE", "authenticated", "(is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))", None),
    ("cursos_documentos", "Read global cursos_documentos", "SELECT", "authenticated", "(empresa_id IS NULL)", None),
    ("cursos_documentos", "Super admin full access cursos_documentos", "ALL", "authenticated", "is_super_admin(auth.uid())", "is_super_admin(auth.uid())"),
    ("cursos_documentos", "Tenant delete cursos_documentos", "DELETE", "authenticated", "(empresa_id = get_user_empresa_id(auth.uid()))", None),
    ("cursos_documentos", "Tenant insert cursos_documentos", "INSERT", "authenticated", None, "(empresa_id = get_user_empresa_id(auth.uid()))"),
    ("cursos_documentos", "Tenant read cursos_documentos", "SELECT", "authenticated", "(empresa_id = get_user_empresa_id(auth.uid()))", None),
    ("cursos_documentos", "Tenant update cursos_documentos", "UPDATE", "authenticated", "(empresa_id = get_user_empresa_id(auth.uid()))", None),
]

ETAPAS = [
    ("4A", "PGR_SST", "PGR (inventário, ações, documentos, revisões, assinaturas) e matriz de risco",
     lambda t: t.startswith("pgr_") or t == "sst_matriz_metodos", "d00e2fedb3805e5eaadf434019a17a8d", 57),
    ("4B", "GHE_PCMSO", "GHE (grupos, setores, funções, riscos, exames) e PCMSO",
     lambda t: t.startswith("ghe_") or t.startswith("pcmso"), "89526d4e4aae5e9eb6c127484b4103f3", 28),
    ("4C", "PPP_OS_SST", "PPP e Ordens de Serviço de SST",
     lambda t: t.startswith("ppp_") or t.startswith("ordens_servico_sst"), "49221cb36787201c5ae2979920ccfe69", 20),
    ("4D", "ESOCIAL_CAT", "eSocial (S-2210, S-2240) e CAT, incluindo os 4 catálogos globais da CAT",
     lambda t: t.startswith("esocial_") or t.startswith("cat_"), "bea8a452a8074450bd136bfe9b4eb372", 39),
    ("4E", "ESTOQUE_CURSOS", "Conferência de estoque, histórico de inventário e documentos de cursos globais",
     lambda t: t in ("conferencia_itens", "conferencias_estoque", "historico_inventario", "cursos_documentos"),
     "6dfaaa695f565fdf3508727c4d8185bf", 19),
]


def lit(s):
    return "NULL" if s is None else "'" + s.replace("'", "''") + "'"


def ident(s):
    return '"' + s.replace('"', '""') + '"'


def ler_spec():
    pols = []
    for linha in open(SPEC, encoding="utf-8"):
        linha = linha.rstrip("\n")
        if not linha or linha.startswith("#"):
            continue
        t, pn, cmd, r, qc, wc, emp = linha.split("|")
        pols.append(dict(t=t, pn=pn, cmd=cmd, r=r, qc=qc, wc=wc, emp=(emp == "true")))
    return pols


def textos(p):
    """Devolve (using_antes, check_antes, using_depois, check_depois)."""
    def um(classe, lado):
        if classe == "-":
            return None, None
        if classe == "S":
            return ESPECIAIS[(p["t"], p["pn"])]
        antes = ANTES[classe]
        if classe == "P2" and not p["emp"]:
            return antes, DEPOIS["P2_CATALOGO"]
        return antes, DEPOIS[classe]
    qa, qd = um(p["qc"], "q")
    wa, wd = um(p["wc"], "w")
    return qa, wa, qd, wd


def bloco_hash(nome_var, filtro_sql):
    return (f"  PERFORM set_config('{nome_var}', (\n"
            "    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||\n"
            "                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),\n"
            "                          E'\\n' ORDER BY schemaname, tablename, policyname))\n"
            f"      FROM pg_policies WHERE {filtro_sql}), true);\n")


def conf_hash(nome_var, filtro_sql, msg):
    return (f"  IF current_setting('{nome_var}', true) IS DISTINCT FROM (\n"
            "    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||\n"
            "                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),\n"
            "                          E'\\n' ORDER BY schemaname, tablename, policyname))\n"
            f"      FROM pg_policies WHERE {filtro_sql}) THEN\n"
            f"    RAISE EXCEPTION '{msg}';\n  END IF;\n")


GRANTS = ("SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\\n'\n"
          "                          ORDER BY table_schema, table_name, grantee, privilege_type))\n"
          "      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')")
FUNCOES = ("SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\\n'\n"
           "                          ORDER BY p.oid::regprocedure::text))\n"
           "      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace")
OPCOES = ("SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,\n"
          "                          E'\\n' ORDER BY c.oid::regclass::text))\n"
          "      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')")


def verif_estado(pols, qual_idx, chk_idx, rotulo):
    """Bloco SQL que confere, política a política, o texto esperado."""
    linhas = []
    for p in pols:
        tx = textos(p)
        q, w = tx[qual_idx], tx[chk_idx]
        linhas.append(f"    ({lit(p['t'])}, {lit(p['pn'])}, {lit(p['cmd'])}, {lit('{' + p['r'] + '}')}, {lit(q)}, {lit(w)})")
    valores = ",\n".join(linhas)
    return (f"  SELECT count(*) INTO _n FROM (VALUES\n{valores}\n  ) AS e(t, pn, cmd, papeis, q, w)\n"
            "  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn\n"
            "   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis\n"
            "     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;\n"
            f"  IF _n <> {len(pols)} THEN\n"
            f"    RAISE EXCEPTION '{rotulo}: % de {len(pols)} políticas no estado esperado. Nada foi alterado.', _n;\n"
            "  END IF;\n")


def alter(p, q, w):
    s = f"ALTER POLICY {ident(p['pn'])} ON public.{p['t']}"
    if q is not None:
        s += f"\n  USING ({q})"
    if w is not None:
        s += f"\n  WITH CHECK ({w})"
    return s + ";\n"


def gerar_etapa(cod, nome, desc, filtro, hash_prod, total_tab, pols_all):
    pols = [p for p in pols_all if filtro(p["t"])]
    tabelas = sorted({p["t"] for p in pols})
    lista_t = ", ".join(lit(t) for t in tabelas)
    filtro_grupo = f"schemaname = 'public' AND tablename IN ({lista_t})"
    filtro_fora = f"schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ({lista_t}))"
    var = cod.lower()
    cab = (
        "-- =============================================================================\n"
        f"-- BLOCO {cod} — Usuário principal limitado à própria árvore de empresas (A3)\n"
        f"--   Grupo: {desc}\n"
        "-- =============================================================================\n"
        "--\n"
        "-- ⚠️  AGUARDANDO APROVAÇÃO. NÃO APLICAR antes do OK do responsável.\n"
        "--\n"
        "-- Gerado por supabase/tests/bloco4/gerar_bloco4.py a partir de\n"
        "-- supabase/tests/bloco4/politicas_afetadas.txt (lido em produção em 09/12/2026).\n"
        "--\n"
        f"-- Altera {len(pols)} políticas em {len(tabelas)} tabelas. Nada é criado nem apagado.\n"
        "-- Troca, em cada política, o \"OR is_principal(auth.uid())\" solto, que libera\n"
        "-- TODAS as empresas para qualquer usuário principal, por:\n"
        "--   * P1/P3/P4/especiais: o termo sai. O mesmo usuário continua passando pelo\n"
        "--     termo que já existe, is_in_user_company_tree(auth.uid(), empresa_id),\n"
        "--     que cobre a empresa dele e as filiais.\n"
        "--   * P2 (apagar/escrever só para principal): vira\n"
        "--     (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)).\n"
        "--   * Catálogos globais sem empresa_id (CAT) e cursos globais: só super admin\n"
        "--     escreve. A leitura continua como está.\n"
        "-- Super admin e service_role não mudam.\n"
        f"-- Desfazer: supabase/pendentes/BLOCO{cod}_ROLLBACK.sql\n"
        "-- =============================================================================\n\nBEGIN;\n\n"
    )
    trava = (
        "-- 1. Trava: o grupo inteiro (estas e as demais políticas das mesmas tabelas)\n"
        "--    precisa estar exatamente como na auditoria; senão para sem alterar nada.\n"
        "DO $$\nDECLARE _n int;\nBEGIN\n"
        f"  SELECT count(*) INTO _n FROM pg_policies WHERE {filtro_grupo};\n"
        f"  IF _n <> {total_tab} THEN\n"
        f"    RAISE EXCEPTION 'Tabelas do grupo {cod} têm % políticas (esperado {total_tab}). Nada foi alterado.', _n;\n"
        "  END IF;\n"
        "  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||\n"
        "                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\\n' ORDER BY tablename, policyname))\n"
        f"        FROM pg_policies WHERE {filtro_grupo}) IS DISTINCT FROM '{hash_prod}' THEN\n"
        f"    RAISE EXCEPTION 'Políticas do grupo {cod} mudaram desde a auditoria. Nada foi alterado.';\n"
        "  END IF;\n"
        + verif_estado(pols, 0, 1, f"Trava {cod}")
        + bloco_hash(f"b{var}.fora", filtro_fora)
        + f"  PERFORM set_config('b{var}.grants', ({GRANTS}), true);\n"
        + f"  PERFORM set_config('b{var}.funcoes', ({FUNCOES}), true);\n"
        + f"  PERFORM set_config('b{var}.opcoes', ({OPCOES}), true);\n"
        "END $$;\n\n"
    )
    mud = "-- 2. A mudança (texto novo de cada política).\n"
    for p in pols:
        qa, wa, qd, wd = textos(p)
        mud += alter(p, qd, wd)
    final = (
        "\n-- 3. Confere tudo antes de gravar. Qualquer diferença desfaz a etapa inteira.\n"
        "DO $$\nDECLARE _n int;\nBEGIN\n"
        + verif_estado(pols, 2, 3, f"Conferência {cod}").replace("Nada foi alterado.", "Tudo desfeito.")
        + "  SELECT count(*) INTO _n FROM pg_policies\n"
        f"   WHERE {filtro_grupo}\n"
        "     AND regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''),\n"
        "                        'is_principal\\(auth\\.uid\\(\\)\\) AND is_in_user_company_tree\\(auth\\.uid\\(\\), empresa_id\\)', '', 'g')\n"
        "         ~ 'is_principal';\n"
        "  IF _n > 0 THEN\n"
        f"    RAISE EXCEPTION 'Ainda há % política(s) do grupo {cod} com principal sem limite de empresa. Tudo desfeito.', _n;\n"
        "  END IF;\n"
        f"  SELECT count(*) INTO _n FROM pg_policies WHERE {filtro_grupo};\n"
        f"  IF _n <> {total_tab} THEN RAISE EXCEPTION 'Número de políticas do grupo mudou. Tudo desfeito.'; END IF;\n"
        + conf_hash(f"b{var}.fora", filtro_fora, f"Política fora do grupo {cod} mudou. Tudo desfeito.")
        + f"  IF current_setting('b{var}.grants', true) IS DISTINCT FROM ({GRANTS}) THEN\n"
        "    RAISE EXCEPTION 'GRANT mudou. Tudo desfeito.';\n  END IF;\n"
        + f"  IF current_setting('b{var}.funcoes', true) IS DISTINCT FROM ({FUNCOES}) THEN\n"
        "    RAISE EXCEPTION 'Função ou permissão de função mudou. Tudo desfeito.';\n  END IF;\n"
        + f"  IF current_setting('b{var}.opcoes', true) IS DISTINCT FROM ({OPCOES}) THEN\n"
        "    RAISE EXCEPTION 'Opção/RLS de tabela mudou. Tudo desfeito.';\n  END IF;\n"
        "END $$;\n\nCOMMIT;\n"
    )
    mig = cab + trava + mud + final

    rb = (
        "-- =============================================================================\n"
        f"-- DESFAZ o BLOCO {cod} — devolve as {len(pols)} políticas ao texto de 09/12/2026.\n"
        "-- ⚠️  Reabre a falha A3 neste grupo (principal volta a ver todas as empresas).\n"
        "--     Só usar em emergência e com autorização.\n"
        "-- =============================================================================\n\nBEGIN;\n\n"
        "-- Trava: só desfaz se o grupo estiver exatamente como o Bloco deixou.\n"
        "DO $$\nDECLARE _n int;\nBEGIN\n"
        + verif_estado(pols, 2, 3, f"Rollback {cod}")
        + "END $$;\n\n"
    )
    for p in pols:
        qa, wa, qd, wd = textos(p)
        rb += alter(p, qa, wa)
    rb += (
        "\nDO $$\nDECLARE _n int;\nBEGIN\n"
        + verif_estado(pols, 0, 1, f"Rollback {cod} (conferência)").replace("Nada foi alterado.", "Tudo desfeito.")
        + "  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||\n"
        "                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\\n' ORDER BY tablename, policyname))\n"
        f"        FROM pg_policies WHERE {filtro_grupo}) IS DISTINCT FROM '{hash_prod}' THEN\n"
        "    RAISE EXCEPTION 'Rollback não reproduziu a assinatura original do grupo. Tudo desfeito.';\n"
        "  END IF;\nEND $$;\n\nCOMMIT;\n"
    )
    base = os.path.join(RAIZ, "supabase", "pendentes")
    open(os.path.join(base, f"BLOCO{cod}_{nome}.sql"), "w", encoding="utf-8").write(mig)
    open(os.path.join(base, f"BLOCO{cod}_ROLLBACK.sql"), "w", encoding="utf-8").write(rb)
    return len(pols), len(tabelas)


def gerar_politicas_homolog(pols_all):
    out = ["-- As 163 políticas de produção nas 67 tabelas do Bloco 4 (texto exato).",
           "-- Gerado por supabase/tests/bloco4/gerar_bloco4.py.", ""]
    for p in pols_all:
        qa, wa, _, _ = textos(p)
        s = f"CREATE POLICY {ident(p['pn'])} ON public.{p['t']} FOR {p['cmd']} TO {p['r']}"
        if qa is not None:
            s += f" USING ({qa})"
        if wa is not None:
            s += f" WITH CHECK ({wa})"
        out.append(s + ";")
    for t, pn, cmd, r, q, w in VIZINHAS:
        s = f"CREATE POLICY {ident(pn)} ON public.{t} FOR {cmd} TO {r}"
        if q is not None:
            s += f" USING ({q})"
        if w is not None:
            s += f" WITH CHECK ({w})"
        out.append(s + ";")
    caminho = os.path.join(RAIZ, "supabase", "tests", "homologacao", "bloco4_politicas.sql")
    open(caminho, "w", encoding="utf-8").write("\n".join(out) + "\n")


if __name__ == "__main__":
    todas = ler_spec()
    assert len(todas) == 147, len(todas)
    soma = 0
    for e in ETAPAS:
        n, nt = gerar_etapa(*e, todas)
        soma += n
        print(f"{e[0]}: {n} políticas em {nt} tabelas")
    assert soma == 147, soma
    gerar_politicas_homolog(todas)
    print("ok")
