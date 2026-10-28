self.onmessage = async ({ data }) => {
  try {
    const { parseAnalysisFiles } = await import("./returns-analysis.import.calc.mjs");
    const { normalizeData } = await import("./returns-analysis.calc.mjs");
    if (data.files.length === 1 && /\.json$/i.test(data.files[0].name)) {
      const backup = JSON.parse(new TextDecoder().decode(data.files[0].buffer));
      if (backup.type !== "kanri-returns-analysis" || backup.version !== 1) throw new Error("Este JSON não é uma base de análise de devoluções do Kanri.");
      self.postMessage({ result: { data: normalizeData(backup.data), warnings: ["A base JSON será mesclada na plataforma e loja escolhidas."], manifest: [], suggestedShop: backup.shopName || "" } });
      return;
    }
    if (!self.XLSX) importScripts("/vendor/xlsx.full.min.js");
    const files = [];
    for (const file of data.files) {
      self.postMessage({ progress: `Lendo ${file.name}…` });
      let workbook;
      if (/\.csv$/i.test(file.name)) {
        let text;
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(file.buffer); }
        catch { text = new TextDecoder("windows-1252").decode(file.buffer); }
        // Texto explícito preserva acentos, zeros dos IDs e datas brasileiras.
        workbook = self.XLSX.read(text, { type: "string", raw: true });
      } else workbook = self.XLSX.read(file.buffer, { type: "array", cellDates: true, raw: true });
      files.push({ name: file.name, modifiedAt: file.modifiedAt, sheets: workbook.SheetNames.map(name => ({ name,
        rows: self.XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: "" }) })) });
    }
    self.postMessage({ progress: "Cruzando pedidos, itens, devoluções e métricas…" });
    self.postMessage({ result: parseAnalysisFiles(files) });
  } catch (error) { self.postMessage({ error: error.message || "Não foi possível ler os arquivos." }); }
};
