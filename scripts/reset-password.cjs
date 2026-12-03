#!/usr/bin/env node
/* Redefine a senha de um acesso local diretamente no banco.
   Uso:
     node scripts/reset-password.cjs <usuario>
     node scripts/reset-password.cjs <usuario> --password "nova-senha-com-12+"
*/

const readline = require("readline");
const { client, runMigrations, queryOne, execute } = require("../src/db");
const { hashPassword } = require("../src/services/auth.service");

function promptHidden(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
      });
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true
    });
    let muted = false;
    const originalWrite = rl._writeToOutput.bind(rl);
    rl._writeToOutput = (string) => {
      if (!muted) originalWrite(string);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const args = process.argv.slice(2);
  const passwordFlag = args.indexOf("--password");
  const username = args.find((arg, index) => !arg.startsWith("--") && index !== passwordFlag + 1);
  let password = passwordFlag >= 0 ? args[passwordFlag + 1] || "" : "";

  if (!username) {
    console.error("Uso: node scripts/reset-password.cjs <usuario> [--password \"nova senha\"]");
    process.exitCode = 1;
    return;
  }

  await runMigrations();

  const user = await queryOne("SELECT username FROM users WHERE username = ?", [username]);
  if (!user) {
    console.error(`Acesso "${username}" não encontrado neste banco.`);
    process.exitCode = 1;
    return;
  }

  if (!password) {
    password = await promptHidden("Nova senha (mínimo 12 caracteres): ");
    const confirmation = await promptHidden("Confirme a nova senha: ");
    if (password !== confirmation) {
      console.error("As senhas não coincidem. Nada foi alterado.");
      process.exitCode = 1;
      return;
    }
  }

  if (String(password).length < 12) {
    console.error("A senha precisa ter pelo menos 12 caracteres. Nada foi alterado.");
    process.exitCode = 1;
    return;
  }

  await execute("UPDATE users SET password_hash = ?, updated_at = ? WHERE username = ?", [
    await hashPassword(password),
    new Date().toISOString(),
    username
  ]);
  // Encerra todas as sessões antigas por segurança.
  await execute("DELETE FROM sessions WHERE username = ?", [username]);

  console.log(`Senha de "${username}" redefinida com sucesso. Entre novamente com a nova senha.`);
}

main()
  .catch((error) => {
    console.error("Falha ao redefinir a senha:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.close();
  });
