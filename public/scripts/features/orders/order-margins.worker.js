self.onmessage = async ({ data }) => {
  try {
    const { parseOrderMarginSheet } = await import("./order-margins.import.calc.js");
    if (!self.XLSX) importScripts("/vendor/xlsx.full.min.js");
    self.postMessage({ progress: `Lendo ${data.name}…` });
    let workbook;
    if (/\.csv$/i.test(data.name)) {
      const bytes = new Uint8Array(data.buffer);
      let text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { text = new TextDecoder("windows-1252").decode(bytes); }
      workbook = self.XLSX.read(text, { type: "string", raw: true });
    } else {
      workbook = self.XLSX.read(data.buffer, { type: "array", cellDates: true, raw: true });
    }
    const sheets = workbook.SheetNames.map(name => ({
      name,
      rows: self.XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: "" })
    }));
    self.postMessage({ progress: "Lendo os pedidos da planilha…" });
    self.postMessage({ result: { ...parseOrderMarginSheet(sheets), fileName: data.name } });
  } catch (error) {
    self.postMessage({ error: error.message || "Não foi possível ler a planilha." });
  }
};
