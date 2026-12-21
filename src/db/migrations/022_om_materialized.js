/* Colunas materiais de margem em om_orders (F2 do plano de margem SQL).
   Os valores resolvidos (precedência manual → planilha → perfil → catálogo,
   hoje calculados a cada leitura em order-margins.service) passam a ser
   persistidos em centavos inteiros na escrita. NULL = custo desconhecido
   (pendente), nunca zero inventado. O payload continua sendo gravado.
   Backfill dos valores diretos do payload; os resolvidos por perfil/
   catálogo vêm de scripts/backfill-om-margem.cjs. */
const COLUMNS = [
  ["gross_cents", "grossCents"],
  ["seller_discount_cents", "sellerDiscountCents"],
  ["fee_cents", "saleFeeCents"],
  ["shipping_cents", "shippingCents"],
  ["tax_cents", "taxCents"],
  ["product_refund_cents", "refundedCents"]
];

module.exports = {
  version: 22,
  name: "om_materialized",
  async up(database) {
    const tx = await database.transaction("write");
    try {
      const hasColumn = async column => {
        const info = await tx.execute("PRAGMA table_info(om_orders)");
        return info.rows.some(row => row.name === column);
      };
      const extras = ["product_cents", "packaging_cents", "other_cents",
        "ads_cents", "affiliate_cents", "credit_cents", "extra_charges_cents"];
      for (const [column] of COLUMNS) {
        if (!(await hasColumn(column))) {
          await tx.execute(`ALTER TABLE om_orders ADD COLUMN ${column} INTEGER`);
        }
      }
      for (const column of extras) {
        if (!(await hasColumn(column))) {
          await tx.execute(`ALTER TABLE om_orders ADD COLUMN ${column} INTEGER`);
        }
      }
      // Backfill apenas dos campos diretos do payload (sem precedência).
      for (const [column, field] of COLUMNS) {
        await tx.execute(
          `UPDATE om_orders SET ${column} = json_extract(payload, '$.${field}')
           WHERE ${column} IS NULL AND json_extract(payload, '$.${field}') IS NOT NULL`
        );
      }
      await tx.execute(
        `UPDATE om_orders SET credit_cents =
           COALESCE(json_extract(payload, '$.marketplaceCreditCents'), 0) +
           COALESCE(json_extract(payload, '$.shippingRevenueCents'), 0)
         WHERE credit_cents IS NULL`
      );
      await tx.execute(
        "UPDATE om_orders SET extra_charges_cents = 0 WHERE extra_charges_cents IS NULL"
      );
      await tx.commit();
    } catch (error) {
      try { await tx.rollback(); } catch {}
      throw error;
    }
  }
};
