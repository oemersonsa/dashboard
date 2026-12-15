/* Erro HTTP padronizado dos serviços: `httpError` retorna o Error;
   `fail` lança direto (uso como statement). */
function httpError(code, statusCode = 400) {
  return Object.assign(new Error(code), { code, statusCode });
}

function fail(code, statusCode = 400) {
  throw httpError(code, statusCode);
}

module.exports = { httpError, fail };
