/* Nomes de mês como usados nas chaves de período do app ("2026-Marco").
   Backups antigos podem trazer "Março"; normalize antes de comparar. */
const MONTHS = ["Janeiro", "Fevereiro", "Marco", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

function canonicalMonth(name) {
  return name === "Março" ? "Marco" : name;
}

module.exports = { MONTHS, canonicalMonth };
