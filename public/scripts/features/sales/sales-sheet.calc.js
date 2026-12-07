import { groupSheinOrders, isSheinExport, parseSheinDate } from "./shein-import.calc.js";
import { groupMercadoLivreOrders, isMercadoLivreExport } from "./mercado-livre-import.calc.js";
import { groupTikTokOrders, isTikTokExport } from "./tiktok-import.calc.js";
import { groupNuvemshopOrders, isNuvemshopExport } from "./nuvemshop-import.calc.js";
import { groupMagaluPackages, isMagaluPackagesExport } from "./magalu-import.calc.js";
import { isShopeeSalesExport } from "./shopee-import.calc.js";
const normalize = value => String(value || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const MARKETPLACE_LABELS = { shein: "Shein", "mercado livre": "Mercado Livre", tiktok: "TikTok", nuvemshop: "Nuvemshop", magalu: "Magalu", shopee: "Shopee" };
const MARKETPLACE_ALIASES = {
  shein: ["shein"],
  "mercado livre": ["mercado livre", "mercadolivre"],
  tiktok: ["tiktok", "tik tok"],
  nuvemshop: ["nuvemshop", "nuvem shop"],
  magalu: ["magalu", "magazine luiza"],
  shopee: ["shopee"]
};
const compact = value => normalize(value).replace(/[^a-z0-9]/g, "");
export function platformMatchesMarketplace(marketplace, platformName) {
  const aliases = MARKETPLACE_ALIASES[marketplace] || [marketplace];
  const name = compact(platformName);
  return aliases.some(alias => name.includes(compact(alias)));
}
const makeHeaders = row => row.map((cell, column) => String(cell || "").trim() || `Coluna ${column + 1}`);
const detectMarketplace = (headers, sheetName) => isSheinExport(headers) ? "shein" : isMercadoLivreExport(headers) ? "mercado livre" : isTikTokExport(headers) ? "tiktok" : isNuvemshopExport(headers) ? "nuvemshop" : isMagaluPackagesExport(headers) ? "magalu" : isShopeeSalesExport(headers, sheetName) ? "shopee" : "";

export function findTable(matrices, platforms, sourcePlatformKey = "", sheetName) {
  const tables = [];
  for (const name of sheetName ? [sheetName] : Object.keys(matrices)) {
    const matrix = matrices[name];
    const candidates = matrix.slice(0, 30).map((row, index) => ({
      index,
      row,
      score: row.reduce((score, cell) => {
        const header = normalize(cell);
        return score + (/data|date|dia|venda|valor|faturamento|pedido|order|sales|amount/.test(header) ? 1 : 0);
      }, 0) + (() => {
        const dateColumn = row.findIndex(cell => /^(data|date|dia)(\s|$)/.test(normalize(cell)));
        return dateColumn < 0 ? 0 : matrix.slice(index + 1, index + 11).filter(next => parseDate(next[dateColumn])).length * 100;
      })()
    })).filter((item) => item.row.filter((cell) => String(cell || "").trim()).length >= 2);
    // O cabeçalho real pode estar acima de uma linha de descrição das colunas
    // (como na exportação da TikTok). Reconhecemos o cabeçalho pelo conteúdo
    // antes de escolher a linha com maior pontuação genérica.
    const recognized = matrix.slice(0, 30).map((row, index) => {
      const headers = makeHeaders(row);
      const marketplace = detectMarketplace(headers, name);
      if (!marketplace) return null;
      const dateColumn = headers.findIndex(cell => /^(data|date|dia)(\s|$)/.test(normalize(cell)));
      const dateHits = dateColumn < 0 ? 0 : matrix.slice(index + 1, index + 11).filter(next => parseDate(next[dateColumn])).length;
      // Prefere o cabeçalho cuja linha seguinte já é um dado (a Shopee repete o
      // cabeçalho antes da tabela diária, depois da linha de resumo mensal).
      const startsData = dateColumn >= 0 && parseDate(matrix[index + 1]?.[dateColumn]) ? 1 : 0;
      // "Produto Pago" ignora pedidos cancelados antes do pagamento, então é a
      // aba preferida quando o arquivo traz as duas. "Pedido Feito" fica como
      // alternativa para arquivos exportados somente com essa aba.
      const priority = marketplace === "shopee" ? (/produto pago/i.test(name) ? 2 : /pedido feito/i.test(name) ? 1 : 0) : 0;
      return { index, row, score: Number.MAX_SAFE_INTEGER, headers, marketplace, startsData, dateHits, priority };
    }).filter(Boolean).sort((a, b) => b.startsData - a.startsData || b.dateHits - a.dateHits || b.priority - a.priority)[0];
    const candidate = recognized || candidates.sort((a, b) => b.score - a.score)[0];
    const index = candidate?.index ?? -1;
    if (index >= 0 && matrix.length > index + 1) {
      const headers = candidate.headers || makeHeaders(matrix[index]);
      const marketplace = candidate.marketplace || "";
      if (marketplace) {
        const matches = platforms.filter(platform => !platform.archived && platformMatchesMarketplace(marketplace, platform.name));
        if (!matches.length) throw new Error(`Cadastre uma plataforma ${MARKETPLACE_LABELS[marketplace]} para importar esta exportação.`);
        const platform = matches.find(item => item.key === sourcePlatformKey) || matches.find(item => normalize(item.name) === marketplace) || matches[0];
        if (marketplace === "shopee") {
          // O painel já entrega totais diários; o Kanri escolhe a aba "Produto
          // Pago" (somente pagos) e o mapeamento automático cuida das colunas.
          tables.push({ matrix, headers, headerIndex: index, name, score: candidate.score, priority: candidate.priority || 0, marketplace, platformKey: platform.key });
        } else {
          const platformName = platform.name;
          const groupedHeaders = ["Data", `${platformName} vendas brutas`, `${platformName} pedidos`, `${platformName} devoluções`, `${platformName} cancelamentos`];
          const rows = matrix.slice(index + 1);
          const details = marketplace === "shein" ? { rows: groupSheinOrders(headers, rows) }
            : marketplace === "tiktok" ? groupTikTokOrders(headers, rows, index + 2)
              : marketplace === "nuvemshop" ? groupNuvemshopOrders(headers, rows, index + 2)
                : marketplace === "magalu" ? groupMagaluPackages(headers, rows, index + 2)
                  : groupMercadoLivreOrders(headers, rows, index + 2);
          tables.push({ matrix: [groupedHeaders, ...details.rows], headers: groupedHeaders, headerIndex: 0, name, score: candidate.score, priority: candidate.priority || 0, marketplace, platformKey: platform.key, details });
        }
      } else {
        tables.push({ matrix, headers, headerIndex: index, name, score: candidate.score });
      }
    }
  }
  if (tables.length) return tables.sort((a, b) => b.score - a.score || (b.priority || 0) - (a.priority || 0))[0];
  throw new Error("Não encontrei uma tabela com cabeçalho e linhas de dados.");
}

export function parseDate(value) {
  const sheinDate = parseSheinDate(value);
  if (sheinDate) return sheinDate;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return { day: value.getDate(), month: value.getMonth() + 1, year: value.getFullYear() };
  const text = String(value || "").trim().slice(0, 10);
  if (text.length === 10 && text[4] === "-" && text[7] === "-") {
    const [year, month, day] = text.split("-").map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth ? { day, month, year } : null;
  }
  const match = String(value || "").trim().match(/^(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{4}))?$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = match[3] ? Number(match[3]) : null;
  const daysInMonth = new Date(year || 2024, month, 0).getDate();
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth ? { day, month, year } : null;
}
