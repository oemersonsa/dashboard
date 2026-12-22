/* Envio de e-mails transacionais.
   Provedor suportado: Resend via HTTPS (RESEND_API_KEY + EMAIL_FROM).
   Sem provedor configurado, retorna false e nenhum e-mail é enviado —
   a recuperação por código (código mostrado na conta) continua disponível. */
async function sendEmail({ to, subject, text }) {
  const apiKey = process.env.RESEND_API_KEY || "";
  const from = process.env.EMAIL_FROM || "Kanri <onboarding@resend.dev>";
  if (!apiKey || !to) return false;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ from, to: [to], subject, text })
    });
    return response.ok;
  } catch {
    return false;
  }
}

module.exports = { sendEmail };
