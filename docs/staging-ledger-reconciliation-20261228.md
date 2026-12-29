# Reconciliación de migraciones staging · 28/12/2026

Proyecto verificado: staging. Se consultaron 188 versiones del ledger remoto, 184 versiones existentes en origin/staging y cuatro remotas ausentes:
- 20261020120000_automatic_price_list_calculation.sql (fuente original 4ec9a9b)
- 20261020170000_supplier_lists_cart.sql (fuente original 8d568a4)
- 20261020173000_supplier_cart_authenticated_only.sql (fuente original 8d568a4)
- 20261027120000_stock_purchase_lots.sql (fuente original 494a6e2)

Las cuatro coinciden con las sentencias del ledger remoto al normalizar whitespace y separadores, y se incorporan sin alteraciones. No se deben reejecutar, reparar el ledger ni alterar la base de producción. Las seis migraciones nuevas de este PR se validan y ejecutan sólo después de un dry-run del proyecto de staging. La divergencia de funcionalidades frontend de los PRs anteriores debe resolverse por separado, sin reintroducir migraciones duplicadas.
