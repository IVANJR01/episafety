import {
  LayoutDashboard, Building2, Network, Users, ShieldCheck, FileText, ClipboardList, BarChart3,
  Flame, Stethoscope, FileHeart, Activity, Briefcase, Package, Boxes, ClipboardCheck,
  Truck, GraduationCap, MessageSquare, Video, FolderOpen, History, FileCheck2, Settings,
  UserCog, Eraser,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

/**
 * O menu lateral inteiro, num lugar só.
 *
 * Antes cada grupo era uma lista solta no AppLayout, com o próprio estado de
 * aberto/fechado e a própria regra de "estou nesta tela?" — sete cópias do
 * mesmo bloco de JSX e uma pilha de exceções por rota. Agora o layout só
 * desenha o que está aqui, e a regra de tela ativa é uma função testável.
 *
 * Regras:
 *  - Só entra item que tem tela de verdade. Nada de rota "em breve".
 *  - Cada destino aparece UMA vez no menu.
 *  - `moduleKey` é a mesma permissão que a tela já usava — reorganizar o
 *    menu não pode liberar nem esconder nada de ninguém.
 *  - `tambem` lista as outras rotas que pertencem ao item (subpáginas,
 *    rotas antigas que redirecionam), para o menu marcar o lugar certo.
 */
export interface ItemMenu {
  path: string;
  label: string;
  icon: LucideIcon;
  moduleKey: string;
  /** Prefixos de rota (e de query, com "?") que também ativam este item. */
  tambem?: string[];
}

export interface ModuloMenu {
  id: string;
  label: string;
  icon: LucideIcon;
  itens: ItemMenu[];
}

export const MODULOS_MENU: ModuloMenu[] = [
  {
    id: "painel",
    label: "Painel",
    icon: LayoutDashboard,
    itens: [
      // A tela de "/" é o painel com EPIs, entregas e estoque — a primeira
      // coisa que se vê ao entrar. Fica UMA vez no menu, aqui.
      { path: "/", label: "Visão Geral", icon: LayoutDashboard, moduleKey: "dashboard" },
    ],
  },
  {
    id: "cadastros",
    label: "Cadastros",
    icon: Building2,
    itens: [
      { path: "/cadastro/empresas", label: "Empresas", icon: Building2, moduleKey: "cadastro_empresas",
        tambem: ["/cadastro/filiais", "/configuracoes", "/cadastro"] },
      // Estabelecimentos, Setores, Funções e GES são abas desta tela.
      { path: "/cadastro/estrutura", label: "Estrutura", icon: Network, moduleKey: "pgr",
        tambem: ["/cadastro/estrutura-ocupacional", "/estrutura-ocupacional", "/cadastro/ghe",
          "/documentacao-sst?aba=ges", "/documentacao-sst?aba=basetecnica", "/documentacao-sst?aba=estrutura"] },
      { path: "/cadastro/funcionarios", label: "Colaboradores", icon: Users, moduleKey: "cadastro_funcionarios",
        tambem: ["/funcionarios"] },
    ],
  },
  {
    id: "seguranca",
    label: "Segurança do Trabalho",
    icon: ShieldCheck,
    itens: [
      { path: "/pgr", label: "PGR", icon: ShieldCheck, moduleKey: "pgr", tambem: ["/programas/pgr", "/campo"] },
      // O item "Elaborar documentos" abre a Central, que elabora LTCAT, laudos de insalubridade/periculosidade,
      // PPP e ordens de serviço; cada um abre a tela própria.
      { path: "/documentacao-sst?aba=elaborar", label: "Elaborar documentos", icon: FileText, moduleKey: "pgr",
        tambem: ["/documentacao-sst", "/ltcat", "/ppp", "/central-ppp", "/programas", "/esocial"] },
      { path: "/inspecoes-se", label: "Inspeções", icon: ClipboardList, moduleKey: "inspecoes_se" },
      { path: "/inspecoes-se/dashboard", label: "Indicadores", icon: BarChart3, moduleKey: "inspecoes_se" },
      { path: "/extintores", label: "Extintores", icon: Flame, moduleKey: "extintores" },
    ],
  },
  {
    id: "saude",
    label: "Saúde Ocupacional",
    icon: Stethoscope,
    itens: [
      // Mesma permissão da Central de Documentação, por onde o PCMSO abria.
      { path: "/pcmso/dashboard", label: "PCMSO", icon: FileHeart, moduleKey: "pgr",
        tambem: ["/pcmso", "/programas/pcmso"] },
      { path: "/aso?aba=asos", label: "ASO", icon: FileText, moduleKey: "aso",
        tambem: ["/aso", "/exames"] },
      { path: "/aso?aba=exames", label: "Exames", icon: Stethoscope, moduleKey: "aso" },
      { path: "/arquivo-digital/vencimentos", label: "Acompanhamento", icon: Activity, moduleKey: "arquivo_digital" },
      { path: "/rh/asos", label: "Portal RH", icon: Briefcase, moduleKey: "portal_rh" },
    ],
  },
  {
    id: "epis",
    label: "EPIs",
    icon: Package,
    itens: [
      { path: "/epis", label: "Equipamentos", icon: Package, moduleKey: "epis" },
      { path: "/epis/controle-contrato", label: "Estoque", icon: Boxes, moduleKey: "estoque_contrato" },
      { path: "/epis/solicitacoes-materiais", label: "Solicitações", icon: ClipboardCheck, moduleKey: "solicitacoes_materiais" },
      { path: "/entregas", label: "Entregas e Fichas", icon: Truck, moduleKey: "entregas" },
      { path: "/relatorios", label: "Relatórios", icon: BarChart3, moduleKey: "relatorios" },
    ],
  },
  {
    id: "treinamentos",
    label: "Treinamentos",
    icon: GraduationCap,
    itens: [
      { path: "/dds", label: "DDS e Presença", icon: MessageSquare, moduleKey: "dds" },
      { path: "/video-treinamentos", label: "Vídeos", icon: Video, moduleKey: "video_treinamentos" },
    ],
  },
  {
    id: "documentos",
    label: "Documentos",
    icon: FolderOpen,
    itens: [
      { path: "/arquivo-digital/dossies", label: "Dossiês", icon: FolderOpen, moduleKey: "arquivo_digital",
        tambem: ["/arquivo-digital/dossie", "/cadastro/funcionarios/"] },
      { path: "/arquivo-digital/historico", label: "Arquivos", icon: History, moduleKey: "arquivo_digital" },
      { path: "/documentacao-sst?aba=emitidos", label: "Emitidos", icon: FileCheck2, moduleKey: "pgr",
        tambem: ["/documentacao-sst?aba=vencimentos"] },
    ],
  },
];

/** Fora dos sete módulos: configuração e manutenção, no rodapé do menu. */
export const MODULO_ADMIN: ModuloMenu = {
  id: "admin",
  label: "Administração",
  icon: Settings,
  itens: [
    { path: "/cadastro/usuarios", label: "Usuários", icon: UserCog, moduleKey: "cadastro_usuarios" },
    { path: "/cadastro/limpeza", label: "Limpeza de Dados", icon: Eraser, moduleKey: "cadastro_empresas" },
    { path: "/arquivo-digital/configuracao", label: "Tipos de Documento", icon: Settings, moduleKey: "arquivo_digital" },
  ],
};

/** Quatro atalhos fixos da barra de baixo no celular. */
export const ATALHOS_CELULAR: ItemMenu[] = [
  { path: "/", label: "Painel", icon: LayoutDashboard, moduleKey: "dashboard" },
  { path: "/epis", label: "EPIs", icon: Package, moduleKey: "epis" },
  { path: "/entregas", label: "Entregas", icon: Truck, moduleKey: "entregas" },
  { path: "/cadastro/funcionarios", label: "Colaboradores", icon: Users, moduleKey: "cadastro_funcionarios" },
];

/** Todos os itens da árvore, módulos e administração. */
export function todosOsItensDoMenu(): ItemMenu[] {
  return [...MODULOS_MENU, MODULO_ADMIN].flatMap((m) => m.itens);
}

/**
 * Quanto a rota atual "casa" com um destino. 0 = não casa.
 *
 * Quanto maior, mais específico: "/inspecoes-se/dashboard" ganha de
 * "/inspecoes-se" na tela de indicadores, e "?aba=exames" ganha de "/aso".
 */
function pontuar(destino: string, pathname: string, search: string): number {
  const [caminho, query] = destino.split("?");
  if (caminho === "/") return pathname === "/" && !query ? 1 : 0;
  const casaCaminho = pathname === caminho || pathname.startsWith(caminho.endsWith("/") ? caminho : `${caminho}/`);
  if (!casaCaminho) return 0;
  let pontos = caminho.length * 10;
  if (query) {
    const pedidos = new URLSearchParams(query);
    const atuais = new URLSearchParams(search);
    for (const [k, v] of pedidos) {
      if (atuais.get(k) !== v) return 0;
    }
    pontos += 5;
  }
  return pontos;
}

/**
 * O item do menu que corresponde à tela aberta — um só.
 *
 * Antes cada item decidia sozinho se estava ativo, e na tela de indicadores
 * de inspeção dois itens acendiam juntos.
 */
export function itemAtivo(pathname: string, search: string, itens: ItemMenu[] = todosOsItensDoMenu()): ItemMenu | null {
  let melhor: ItemMenu | null = null;
  let melhorPontos = 0;
  for (const item of itens) {
    for (const destino of [item.path, ...(item.tambem || [])]) {
      // Um destino em `tambem` vale menos que o próprio caminho do item, para
      // "/documentacao-sst?aba=emitidos" (Emitidos) ganhar de
      // "/documentacao-sst" (prefixo genérico de Elaborar documentos).
      const p = pontuar(destino, pathname, search) - (destino === item.path ? 0 : 1);
      if (p > melhorPontos) { melhor = item; melhorPontos = p; }
    }
  }
  return melhor;
}

/** Em que módulo está um item. */
export function moduloDoItem(item: ItemMenu | null): ModuloMenu | null {
  if (!item) return null;
  return [...MODULOS_MENU, MODULO_ADMIN].find((m) => m.itens.includes(item)) ?? null;
}
