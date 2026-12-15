/* Adiciona a coluna apenas se ela ainda não existir, tornando as
   migrations repetíveis após crash ou execução concorrente. */
async function addColumn(client, table, column, ddl) {
  const info = await client.execute(`PRAGMA table_info(${table})`);
  if (info.rows.some(row => row.name === column)) return;
  await client.execute(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

module.exports = { addColumn };
