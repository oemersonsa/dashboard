/* Centavos inteiros nos lançamentos diários (F1 do plano de margem SQL).
   `sales.amount`/`returns.amount` são REAL (reais) desde a migration 001;
   as colunas novas guardam o mesmo valor em centavos para a leitura
   preferir inteiro exato. Aditiva: não remove nem altera as colunas REAL,
   que continuam sendo gravadas (escrita dupla) para rollback simples. */
module.exports = {
  version: 21,
  name: "daily_cents",
  async up(database) {
    const tx = await database.transaction("write");
    try {
      const hasColumn = async (table, column) => {
        const info = await tx.execute(`PRAGMA table_info(${table})`);
        return info.rows.some(row => row.name === column);
      };
      if (!(await hasColumn("sales", "amount_cents"))) {
        await tx.execute("ALTER TABLE sales ADD COLUMN amount_cents INTEGER");
      }
      if (!(await hasColumn("sales", "refund_cents"))) {
        await tx.execute("ALTER TABLE sales ADD COLUMN refund_cents INTEGER");
      }
      if (!(await hasColumn("returns", "amount_cents"))) {
        await tx.execute("ALTER TABLE returns ADD COLUMN amount_cents INTEGER");
      }
      await tx.execute("UPDATE sales SET amount_cents = CAST(ROUND(amount * 100) AS INTEGER) WHERE amount_cents IS NULL");
      if (await hasColumn("sales", "refund_amount")) {
        await tx.execute("UPDATE sales SET refund_cents = CAST(ROUND(refund_amount * 100) AS INTEGER) WHERE refund_cents IS NULL");
      }
      await tx.execute("UPDATE returns SET amount_cents = CAST(ROUND(amount * 100) AS INTEGER) WHERE amount_cents IS NULL");
      await tx.commit();
    } catch (error) {
      try { await tx.rollback(); } catch {}
      throw error;
    }
  }
};
