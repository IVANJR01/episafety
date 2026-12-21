/**
 * Mede as telas públicas do PR de mobile crítico.
 * Uso: node scripts/mobile-critico.mjs [baseUrl]
 * Não lê credenciais. Telas internas redirecionam para /login.
 */
import { chromium } from "playwright";

const base = process.argv[2] || "http://127.0.0.1:4173";
const viewports = [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
];

const browser = await chromium.launch({ channel: "chrome", headless: true });
const linhas = [];

for (const vp of viewports) {
  const page = await browser.newPage({ viewport: vp });
  for (const rota of ["/login", "/verificar", "/entregas", "/aso", "/arquivo-digital/vencimentos"]) {
    await page.goto(base + rota, { waitUntil: "networkidle", timeout: 30000 });
    const url = page.url();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const medida = { viewport: `${vp.width}x${vp.height}`, rota, urlFinal: url.replace(base, ""), overflowPx: overflow };

    if (url.includes("/verificar")) {
      const input = page.locator("#codigo");
      const botao = page.getByRole("button", { name: "Verificar" });
      const exemplo = page.getByText("Exemplo: fa7f39bb97c459cd63e78345e116191e75f60b8a");
      const boxInput = await input.boundingBox();
      const boxBotao = await botao.boundingBox();
      const boxExemplo = await exemplo.boundingBox();
      const fonte = await input.evaluate((el) => getComputedStyle(el).fontSize);
      const exemploCortado = boxExemplo
        ? await exemplo.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
        : true;
      medida.fonteInputPx = fonte;
      medida.alturaInput = boxInput ? Math.round(boxInput.height) : null;
      medida.botao = boxBotao ? `${Math.round(boxBotao.width)}x${Math.round(boxBotao.height)}` : null;
      medida.exemploCortado = exemploCortado;
      medida.exemploLargura = boxExemplo ? Math.round(boxExemplo.width) : null;
    }

    if (url.includes("/login")) {
      const campos = page.locator("input");
      const n = await campos.count();
      const fontes = [];
      for (let i = 0; i < n; i++) {
        const el = campos.nth(i);
        if (await el.isVisible()) fontes.push(await el.evaluate((node) => getComputedStyle(node).fontSize));
      }
      medida.fontesInputsVisiveis = fontes;
    }

    linhas.push(medida);
  }
  await page.close();
}

await browser.close();
console.log(JSON.stringify(linhas, null, 2));
