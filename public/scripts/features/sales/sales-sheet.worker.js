/* Leitura, identificação de cabeçalhos e consolidação fora da interface. */
let matrices = {};

// A mesma exportação de vendas alimenta os pedidos por margem e a análise
// de devoluções, em qualquer página do sistema. A leitura extra fica
// restrita ao worker e não impede a importação dos totais diários se a
// planilha trouxer algo fora do formato esperado (a Shopee diária, sem
// grão de pedido, fica de fora).
async function withOrderImport(table) {
  if (!table?.marketplace) return table;
  try {
    const { parseMarketplaceOrderSheet } = await import("../orders/order-margins.adapters.calc.js");
    const sheets = Object.entries(matrices).map(([name, rows]) => ({ name, rows }));
    return { ...table, orderImport: parseMarketplaceOrderSheet(table.marketplace, sheets) };
  } catch {
    return { ...table, orderImport: null };
  }
}

self.onmessage = async ({ data }) => {
  try {
    const { findTable } = await import("./sales-sheet.calc.js");
    if (data.type === "read") {
      self.postMessage({ progress: "Lendo o arquivo em segundo plano…" });
      if (!self.XLSX) importScripts("/vendor/xlsx.full.min.js");
      // CSV não tem assinatura binária e pode vir em UTF-8 (Magalu) ou
      // Windows-1252 (Nuvemshop). Decodificamos o texto antes de entregar ao
      // XLSX para não trocar os acentos; XLSX/XLS seguem pelo buffer original.
      const bytes = new Uint8Array(data.buffer);
      const binary = (bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf);
      let content = data.buffer;
      let options = { type: "array", cellDates: true, raw: true };
      if (!binary) {
        let text;
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
        catch { text = new TextDecoder("windows-1252").decode(bytes); }
        content = text;
        options = { type: "string", cellDates: true, raw: true };
      }
      const workbook = self.XLSX.read(content, options);
      matrices = {};
      for (let index = 0; index < workbook.SheetNames.length; index++) {
        const name = workbook.SheetNames[index];
        self.postMessage({ progress: `Preparando aba ${index + 1} de ${workbook.SheetNames.length}…` });
        matrices[name] = self.XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: "" });
      }
      self.postMessage({ progress: "Consolidando os dados…" });
      const table = await withOrderImport(findTable(matrices, data.platforms));
      self.postMessage({ id: data.id, result: { table, sheets: workbook.SheetNames } });
    } else {
      const table = await withOrderImport(findTable(matrices, data.platforms, data.platformKey, data.name));
      self.postMessage({ id: data.id, result: table });
    }
  } catch (error) { self.postMessage({ id: data.id, error: error.message || "Não foi possível ler a planilha." }); }
};
