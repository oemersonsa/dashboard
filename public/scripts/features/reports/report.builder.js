import { state, getPeriodLabel } from "../../core/state.js";
import { slugify } from "../../core/format.js";
import { openModal } from "../../ui/modal.js";
import { getComparisonPeriod } from "../sales/sales.calc.js";
import { getCachedAccountProfile } from "../account/account.ui.js";
import { buildReportDocument, formatExportDate } from "./report.document.js";
import { exportReportCsv, exportReportXlsx } from "./report.export.js";
import { toastSuccess, toastError } from "../../ui/toast.js";
import { loadImageExporter } from "../../core/libraries.js";

let bound = false;

export function init() {
  if (!bound) { bindEvents(); bound = true; }
}

export function openReport() {
  const month = state.currentMonth;
  const monthLabel = getPeriodLabel(month);
  const comparison = getComparisonPeriod(month);
  const profile = getCachedAccountProfile();
  const brandName = profile?.displayName || state.auth?.username || "";

  const documentHtml = buildReportDocument({
    monthLabel,
    comparison,
    platforms: state.platforms,
    brandName
  });

  const content = document.getElementById("reportContent");
  if (!content) return;
  content.innerHTML = documentHtml;

  const title = document.getElementById("reportTitle");
  if (title) title.textContent = "Relatório de Vendas";
  const subtitle = document.getElementById("reportSubtitle");
  if (subtitle) subtitle.textContent = `${monthLabel} · Desempenho completo de vendas`;

  openModal("reportModal");
  const modal = document.querySelector("#reportModal .rmodal");
  if (modal) modal.scrollTop = 0;
}

/* ═══ EXPORTAR PNG ═══
   O documento é clonado com largura fixa (1080px) e capturado em
   escala 2× → 2160px de largura. A altura acompanha todo o conteúdo,
   sem cortes, paginação ou rolagem horizontal. */
export async function exportReportPNG() {
  const button = document.getElementById("exportReportButton");
  const documentElement = document.getElementById("reportDocument");
  if (!documentElement) {
    window.dashboard?.toastError("Não foi possível exportar");
    return;
  }

  const oldLabel = button?.textContent || "";
  if (button) { button.disabled = true; button.textContent = "Exportando..."; }

  const exportRoot = document.createElement("div");
  exportRoot.className = "report-export-root";
  Object.assign(exportRoot.style, {
    position: "fixed",
    left: "0",
    top: "0",
    zIndex: "-1",
    opacity: "0",
    pointerEvents: "none",
    width: "1080px",
    background: "#07111B"
  });

  const clone = documentElement.cloneNode(true);
  clone.removeAttribute("id");
  clone.querySelectorAll("[id]").forEach((element) => element.removeAttribute("id"));
  clone.classList.add("report-doc--export");

  const exportDate = clone.querySelector("[data-report-export-date]");
  if (exportDate) exportDate.textContent = `Exportado em ${formatExportDate(new Date())}`;
  Object.assign(clone.style, {
    width: "1080px",
    maxWidth: "none",
    margin: "0",
    animation: "none",
    transform: "none"
  });

  exportRoot.appendChild(clone);
  document.body.appendChild(exportRoot);

  try {
    await loadImageExporter();
    await document.fonts?.ready;

    const images = [...clone.querySelectorAll(".platform-icon-img")];
    images.forEach((image) => {
      image.loading = "eager";
      image.crossOrigin = "anonymous";
      const src = image.getAttribute("src");
      if (src) { image.removeAttribute("src"); image.setAttribute("src", src); }
    });
    await Promise.race([
      Promise.allSettled(images.map((image) => image.decode?.())),
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
    images.forEach((image) => {
      if (!image.isConnected) return;
      if (!image.complete || image.naturalWidth === 0) image.remove();
    });

    const canvas = await window.html2canvas(clone, {
      backgroundColor: "#07111B",
      scale: 2,
      useCORS: true,
      allowTaint: false,
      logging: false,
      scrollX: 0,
      scrollY: 0,
      onclone: (clonedDocument) => {
        const root = clonedDocument.querySelector(".report-export-root");
        if (root) root.style.opacity = "1";
        const exported = clonedDocument.querySelector(".report-doc--export");
        if (exported) {
          exported.style.width = "1080px";
          exported.style.maxWidth = "none";
          exported.style.animation = "none";
          exported.style.transform = "none";
        }
      }
    });

    const url = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = url;
    link.download = `relatorio-de-vendas-${slugify(getPeriodLabel(state.currentMonth))}.png`;
    link.click();
    window.dashboard?.toastSuccess("PNG exportado");
  } catch (error) {
    console.error(error);
    window.dashboard?.toastError("Erro ao exportar PNG");
  } finally {
    exportRoot.remove();
    if (button) { button.disabled = false; button.textContent = oldLabel; }
  }
}

/* ═══ EXPORTAR CSV ═══ */
async function handleExportCsv() {
  const button = document.getElementById("exportReportCsvButton");
  const oldLabel = button?.textContent || "";
  if (button) { button.disabled = true; button.textContent = "Exportando..."; }

  try {
    await exportReportCsv(state.currentMonth, state);
    toastSuccess("CSV exportado com sucesso");
  } catch (error) {
    console.error("Falha ao exportar CSV:", error);
    toastError("Não foi possível exportar o CSV");
  } finally {
    if (button) { button.disabled = false; button.textContent = oldLabel; }
  }
}

/* ═══ EXPORTAR EXCEL ═══ */
async function handleExportXlsx() {
  const button = document.getElementById("exportReportXlsxButton");
  const oldLabel = button?.textContent || "";
  if (button) { button.disabled = true; button.textContent = "Exportando..."; }

  try {
    await exportReportXlsx(state.currentMonth, state);
    toastSuccess("Excel exportado com sucesso");
  } catch (error) {
    console.error("Falha ao exportar Excel:", error);

    // Fallback para CSV + aviso
    toastError("Não foi possível exportar em Excel. Gerando CSV...");
    try {
      await exportReportCsv(state.currentMonth, state);
      toastSuccess("CSV exportado (fallback)");
    } catch (fallbackError) {
      console.error("Falha no fallback de CSV:", fallbackError);
      toastError("Não foi possível exportar o relatório");
    }
  } finally {
    if (button) { button.disabled = false; button.textContent = oldLabel; }
  }
}

function bindEvents() {
  document.getElementById("exportReportButton")?.addEventListener("click", exportReportPNG);
  document.getElementById("exportReportCsvButton")?.addEventListener("click", handleExportCsv);
  document.getElementById("exportReportXlsxButton")?.addEventListener("click", handleExportXlsx);
}
