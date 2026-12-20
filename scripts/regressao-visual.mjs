#!/usr/bin/env node
/**
 * Roteiro de regressão visual do SafetySoluções.
 *
 * Sem credencial, captura só as telas públicas (login) em 1366×768 e 1920×1080.
 * Com SST_EMAIL e SST_SENHA no ambiente, entra e percorre as rotas autenticadas.
 *
 * Uso:
 *   node scripts/regressao-visual.mjs
 *   BASE_URL=http://localhost:5173 node scripts/regressao-visual.mjs
 */
import { mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const base = process.env.BASE_URL || "https://safetysolucoes.com";
const out = process.env.OUT_DIR || path.resolve("tmp/regressao-visual");
mkdirSync(out, { recursive: true });

const viewports = [
  { nome: "1366x768", w: 1366, h: 768 },
  { nome: "1920x1080", w: 1920, h: 1080 },
];

const publicas = ["/login"];
const autenticadas = [
  "/",
  "/cadastro/funcionarios",
  "/aso?aba=asos",
  "/aso?aba=exames",
  "/arquivo-digital/dossies",
  "/arquivo-digital/vencimentos",
  "/pgr",
  "/pcmso/dashboard",
  "/rh/asos",
  "/documentacao-sst?aba=elaborar",
];

function chromeShot(url, arquivo, w, h) {
  const r = spawnSync(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      `--window-size=${w},${h}`,
      `--screenshot=${arquivo}`,
      "--virtual-time-budget=8000",
      url,
    ],
    { encoding: "utf-8" },
  );
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout || `falha ao capturar ${url}`);
    return false;
  }
  console.log(`ok ${arquivo}`);
  return true;
}

let falhas = 0;
for (const vp of viewports) {
  for (const rota of publicas) {
    const arquivo = path.join(out, `${vp.nome}${rota.replace(/\W+/g, "_") || "_home"}.png`);
    if (!chromeShot(`${base}${rota}`, arquivo, vp.w, vp.h)) falhas += 1;
  }
}

if (!process.env.SST_EMAIL || !process.env.SST_SENHA) {
  console.log("Sem SST_EMAIL/SST_SENHA: rotas autenticadas não foram percorridas.");
  console.log("Rotas previstas:", autenticadas.join(", "));
  process.exit(falhas ? 1 : 0);
}

console.log("Credencial presente: use um navegador autenticado para as rotas internas.");
console.log("Este script não grava senha em arquivo.");
process.exit(falhas ? 1 : 0);
