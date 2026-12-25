# AGENTS.md — EPISafety

Regras permanentes para qualquer agente que trabalhe neste repositório.
Detalhes de domínio e armadilhas do banco: `.claude/skills/episafety/SKILL.md`
(leia antes de mexer em schema, documentos ou regras de norma).
UI/UX, design system e auditoria visual: `.agents/skills/design-master-premium-max/SKILL.md`.
Operação, segurança de produção, MFA/AAL2, backup e Drive: `docs/PROCEDIMENTO_OPERACIONAL_PRODUCAO.md` e `docs/POLITICA_RETENCAO_BACKUP.md`.

## Continuidade

- Ao retomar uma tarefa anterior ou sem contexto, leia primeiro o
  `STATUS.md` (estado, pendências, próximas ações) e só depois os
  documentos que ele aponta.
- Após alteração significativa (funcionalidade entregue, bug corrigido,
  migração criada/aplicada, decisão técnica), atualize o `STATUS.md`
  com trechos curtos: só fatos verificados, sem duplicar a documentação
  existente (aponte o arquivo) e sem marcar como concluído o que não foi
  validado.

## Contexto

- Sistema de SST (EPI, ASO, PGR, PCMSO, LTCAT, PPP, inspeções, extintores,
  eSocial). Usuário final: técnico de segurança, não programador.
- Pilha: React 18 + TypeScript + Vite + Tailwind + shadcn/ui (Radix) +
  TanStack Query + Supabase (Postgres, Auth, Storage, Edge Functions).
  Roda como PWA (`src/sw`), via Capacitor e na Vercel (`vercel.json`).
- Estrutura: telas em `src/pages/<modulo>`, componentes em
  `src/components/<modulo>`, regras de negócio em `src/lib`, hooks em
  `src/hooks`, autenticação em `src/contexts/AuthContext.tsx`, cliente e
  tipos em `src/integrations/supabase`, testes em `src/test` ou ao lado do
  arquivo, funções de borda em `supabase/functions` (compartilhado em
  `_shared`), migrações em `supabase/migrations`.

## Idioma

- Respostas, comentários de código e commits em português do Brasil.
- Explique ao usuário o que muda **na tela**, não nomes de funções.
- Nomes de arquivos/funções novos seguem o padrão existente (português, camelCase).

## Desenvolvimento

- Mudança mínima e cirúrgica: altere só o necessário para a tarefa.
  Sem refatorações, renomeações ou reformatação não solicitadas.
- Reutilize o que existe (`src/components/ui`, hooks, `src/lib`) antes de
  criar algo novo. Não adicione dependência se uma atual resolve.
- Regra de norma/cálculo vai em `src/lib/<assunto>.ts` com teste, nunca no
  componente. Uma só fonte de verdade; extraia, não copie.
- Documentos (PDF, Word, Excel, ZIP) são gerados no navegador com as
  bibliotecas já instaladas. Não crie backend para isso.
- Dados remotos via TanStack Query; respeite o cache persistido e o modo
  offline (`src/sw/servicoOffline.js`).
- Tipagem estrita: sem `any` novo; tipos do banco vêm de
  `src/integrations/supabase/types.ts`.

## Banco de dados (Supabase)

- Leia o schema atual antes de alterá-lo. Toda mudança vira migração nova
  em `supabase/migrations`; nunca edite migração já aplicada.
- SQL a aplicar manualmente fica em `supabase/pendentes` com instrução no
  `LEIA-ME.md`.
- Toda tabela nova com RLS habilitado e políticas explícitas.
- Funções `security definer` com `set search_path to ''` e nomes
  qualificados (`public.`, `extensions.`).
- Nunca execute `DROP`, `TRUNCATE`, `DELETE`/`UPDATE` sem `WHERE` ou
  restauração de dados sem confirmação explícita do usuário.

## Segurança

- Nunca leia, exiba, copie ou comite `.env*`, chaves, tokens ou senhas.
  Use `.env.example` como referência de variáveis.
- `service_role` e segredos só em Edge Functions (via secrets), nunca no
  front-end.
- Edge Functions validam o JWT/permissão do chamador e os dados de entrada;
  não confie no cliente.
- Não enfraqueça RLS, autenticação, MFA, assinatura digital, permissões
  ou cabeçalhos de segurança do `vercel.json`.
- Dados de saúde (ASO, PCMSO, CAT) são sensíveis (LGPD): não registre em
  log nem envie a serviços externos sem necessidade.

## Preservação de funcionalidades

- Não remova nem altere comportamento existente (telas, rotas, campos,
  exportações, fluxo offline, assinaturas) sem pedido explícito.
- Antes de mudar algo compartilhado, localize quem usa (busca no código).
- Mantenha compatibilidade com dados já gravados e com o app Capacitor/PWA.
- Bug corrigido ganha teste que reproduz o problema quando viável.
- Antes de entregar: `npm run typecheck`, `npm test` e `npm run build`.
  Informe falhas em vez de ocultá-las.

## Economia de tokens

- Busque antes de ler: use pesquisa por nome/trecho e leia só os arquivos
  e intervalos de linhas relevantes.
- Ignore `node_modules`, `dist`, `bun.lock*`, `package-lock.json`,
  `src/integrations/supabase/types.ts` (consulte só o trecho da tabela),
  `docs/lovable-forensic`, `scratch` e arquivos `.md` antigos da raiz,
  salvo se a tarefa exigir.
- Agrupe leituras e comandos independentes numa mesma rodada; não releia
  arquivo já lido sem mudança.
- Edite com trechos pontuais; não reescreva arquivos inteiros.
- Respostas curtas: resumo do que mudou e como verificar, sem repetir
  código já aplicado.
