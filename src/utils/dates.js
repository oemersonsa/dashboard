function nowIso() {
  return new Date().toISOString();
}

/* Próxima versão ISO estritamente maior que a anterior (versionamento otimista). */
function nextVersionIso(previous) {
  return new Date(Math.max(Date.now(), (Date.parse(previous) || 0) + 1)).toISOString();
}

module.exports = { nowIso, nextVersionIso };
