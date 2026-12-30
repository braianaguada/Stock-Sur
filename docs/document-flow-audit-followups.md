# Document and service workflow audit – remaining follow-up candidates

Scope: reviewed staging 263a99f and subsequent local fixes, using source review,
synthetic browser probes and rollback-only PostgreSQL fixtures. No production or
historical issued documents were changed.

## Fixed in the current candidate

- Service quote explicit zero, cleared price/quantity, decimal precision and
  totals; SQL rejects mismatched amounts, invalid FX/tax, cross-tenant customers
  and unauthorized direct state transitions. A legacy positive line total with
  no quantity/price must match one unchanged saved draft line exactly.
- Cost provenance distinguishes default zero from explicitly confirmed zero.
  Commercial picker, draft snapshot, conversion, duplicate, return and v3
  analysis preserve this. Historical issued rows are untouched.
- Catalogue key regression and native printing/download were verified again
  in strict synthetic browser probes.

## Follow-ups

### 1. All-catalog atomic draft totals and eligibility

Evidence: the deployed save_document_draft_atomic definition (040000) reconciles
header and per-line quantity/price/tax only when manual_count > 0. Catalog-only
payloads have weaker server checks, though the current browser computes
reconciled cents. Catalog linkage checks tenant existence rather than active
membership in the selected list.

Risk: an old client/API/stale state can submit incoherent totals or a product
whose active list/unit eligibility changed. Source-proven; reproduce invalid
payloads in rollback before modifying SQL.

Safe design: validate all new/materially edited commercial lines at stored
decimal precision with explicit discount/tax rules and reconciled header
cents. Check active list/product and unit eligibility. Preserve issued rows
and an unchanged legacy draft's historical recorded price; fail with exact
line guidance rather than silently reprice. Fixtures: catalog/mixed, offsetting
changes, disabled product, changed unit, tenant isolation, older API, rollback.
Standard all-catalog budget-to-remito conversion should use the same unit and
availability gates as manual-link wizard without changing approved snapshots.

### 2. Recovery after uncertain draft-save response and repeated sharing

Evidence: useServiceDocumentMutations populates progress.current.documentId
only after the save RPC response. If server committed but network failed, retry
can send null document ID and create a duplicate. The ref resets on close/F5.
Commercial editor marks uncertainty within the session, but closing/F5 clears
it and leaves the operator to inspect the list. Source-proven; no deliberate
remote loss or real commercial document was used.

Safe design: additive receipt-based RPC, client-generated UUID scoped to
tenant/effective actor and persisted before request. Server serializes by UUID,
stores request signature and resulting document ID atomically, returns original
ID on identical retry, rejects changed payload on same key. Use same ID for
attachment completion and state transition. Do not send messages automatically
again on retry. Recover confirmed/unknown status after F5. Keep compatibility
with existing RPC signatures. For attachments, use stable per-attachment path
and check exact uploaded bytes/metadata after ambiguity before retry. Synthetic
browser loses response after commit, reloads, retries, proves one document,
one attachment and one transition. Avoid unnecessary customer/form data in
local recovery storage.

### 3. Propagate cost provenance to all operational price views

076500 introduces authoritative item_pricing_base.cost_known: default legacy
zero without evidence is unknown; explicit accepted zero is known. Documents
consumes it. Items, pricing tables, quick-price and list metrics should use the
same permitted read path, so missing costs do not look free or evaluable for
profit. Preserve valid particular overrides independently of missing cost.
Do not infer historical provenance; show incomplete cost coverage.

## Rollout

Separate follow-ups from 076000/076350/076500. Real rollback fixtures and
synthetic browser regressions before staging deployment; production out of
scope. Do not represent as implemented until corresponding tests and deployment.
