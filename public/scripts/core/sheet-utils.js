/* Utilitários compartilhados pelos importadores de planilha (vendas/pedidos).
   `normalize`: NFD → sem acento → minúsculas, para casar cabeçalhos com
   grafias diferentes entre plataformas. */
export function normalize(value) {
  return String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function present(value) {
  return String(value ?? "").trim() !== "";
}
