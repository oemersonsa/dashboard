/* View de margem por pedido (F3 do plano de margem SQL): fonte única de
   leitura sobre as colunas materiais da migration 022. Aritmética inteira;
   resultado só existe quando o pedido é elegível (pago/BRL) e nenhum custo
   exigido é NULL. om_order_charges NÃO entra na soma: são a trilha da
   planilha (mesmos valores de tarifa/frete já resolvidos nas colunas),
   somá-los duplicaria o desconto. Idempotente via CREATE VIEW IF NOT EXISTS
   sobre definição fixa; para alterar a fórmula, migration nova com DROP+CREATE. */
module.exports = {
  version: 23,
  name: "order_margin_view",
  async up(client) {
    await client.execute(`
      CREATE VIEW IF NOT EXISTS v_order_margin AS
      SELECT
        o.user_id, o.platform_key, o.order_id, o.date_created,
        json_extract(o.payload, '$.status') AS status,
        COALESCE(json_extract(o.payload, '$.currency'), 'BRL') AS currency,
        COALESCE(json_extract(o.payload, '$.returnState'), 'none') AS return_state,
        o.gross_cents, COALESCE(o.seller_discount_cents, 0) AS seller_discount_cents,
        o.fee_cents, o.shipping_cents, o.tax_cents,
        o.product_cents, o.packaging_cents, o.other_cents,
        o.ads_cents, o.affiliate_cents, o.product_refund_cents,
        COALESCE(o.credit_cents, 0) AS credit_cents,
        COALESCE(o.extra_charges_cents, 0) AS extra_charges_cents,
        (o.gross_cents - COALESCE(o.seller_discount_cents, 0)
          - COALESCE(o.product_refund_cents, 0)) AS net_revenue_cents,
        CASE
          WHEN json_extract(o.payload, '$.status') = 'paid'
           AND COALESCE(json_extract(o.payload, '$.currency'), 'BRL') = 'BRL'
           AND o.gross_cents IS NOT NULL
           AND o.fee_cents IS NOT NULL AND o.shipping_cents IS NOT NULL
           AND o.product_cents IS NOT NULL AND o.packaging_cents IS NOT NULL
           AND o.tax_cents IS NOT NULL AND o.other_cents IS NOT NULL
           AND o.ads_cents IS NOT NULL AND o.affiliate_cents IS NOT NULL
           AND o.product_refund_cents IS NOT NULL
           AND COALESCE(json_extract(c.payload, '$.reviewed'), 0) = 1
           AND COALESCE(json_extract(o.payload, '$.returnState'), 'none') <> 'in_progress'
          THEN o.gross_cents - COALESCE(o.seller_discount_cents, 0)
             - (o.fee_cents + o.shipping_cents + o.product_cents + o.packaging_cents
                + o.tax_cents + o.other_cents + o.ads_cents + o.affiliate_cents
                + o.product_refund_cents)
             - COALESCE(o.extra_charges_cents, 0) + COALESCE(o.credit_cents, 0)
          ELSE NULL
        END AS result_cents,
        CASE
          WHEN json_extract(o.payload, '$.status') = 'paid'
           AND o.gross_cents IS NOT NULL
           AND (o.fee_cents IS NULL OR o.shipping_cents IS NULL
             OR o.product_cents IS NULL OR o.packaging_cents IS NULL
             OR o.tax_cents IS NULL OR o.other_cents IS NULL
             OR o.ads_cents IS NULL OR o.affiliate_cents IS NULL
             OR o.product_refund_cents IS NULL
             OR COALESCE(json_extract(c.payload, '$.reviewed'), 0) <> 1
             OR COALESCE(json_extract(o.payload, '$.returnState'), 'none') = 'in_progress')
          THEN 1 ELSE 0
        END AS pending
      FROM om_orders o
      LEFT JOIN om_order_costs c
        ON c.user_id = o.user_id AND c.platform_key = o.platform_key AND c.order_id = o.order_id
    `);
  }
};
