const { MAX_BODY_BYTES } = require("../config/env");
const { Errors } = require("../utils/errors");
const { HttpError } = require("../utils/errors");

function invalidJson() {
  return new HttpError(400, "invalid_json");
}

async function readJsonBody(req, { maxBytes = MAX_BODY_BYTES } = {}) {
  const contentType = String(req.headers["content-type"] || "");
  if (!contentType.includes("application/json") && !contentType.includes("+json")) {
    throw Errors.unsupportedType();
  }
  // A Vercel pode entregar o JSON já lido; nesse caso o stream está consumido.
  if (req.body !== undefined) {
    const raw = typeof req.body === "string" || Buffer.isBuffer(req.body)
      ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(raw) > maxBytes) throw Errors.tooLarge();
    try { return JSON.parse(raw.toString()); }
    catch { throw invalidJson(); }
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw Errors.tooLarge();
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw invalidJson(); }
}

module.exports = { readJsonBody };
