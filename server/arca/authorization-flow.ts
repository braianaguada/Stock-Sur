import type { AuthorizedVoucher, InvoiceSnapshot } from "./homologation";

type Attempt = { id: string; state: "RESERVED" | "IN_FLIGHT" | "UNCERTAIN" | "AUTHORIZED" | "REJECTED"; snapshot: InvoiceSnapshot };
type FiscalClient = {
  lastAuthorized: (key: Pick<InvoiceSnapshot, "pointOfSale" | "invoiceType">) => Promise<number>;
  submit: (snapshot: InvoiceSnapshot) => Promise<{ status:"authorized"; voucher:AuthorizedVoucher } | { status:"rejected"; codes:number[] }>;
  consult: (snapshot: InvoiceSnapshot) => Promise<{ status:"authorized"; voucher:AuthorizedVoucher } | { status:"not_found" }>;
};
interface AttemptStore {
  getOpenOrAuthorized: () => Promise<Attempt | null>;
  // Reserve by issuer/CUIT, environment, POS, type and number, with immutable fiscal values. Must serialize DB transaction.
  reserve: (number: number) => Promise<Attempt>;
  // CAS RESERVED->IN_FLIGHT. No network emission unless this operation succeeds.
  claim: (attemptId: string) => Promise<boolean>;
  reclaim?: (attemptId: string) => Promise<boolean>;
  markUncertain: (attemptId: string) => Promise<void>;
  finish: (attemptId: string, result: {status:"authorized";voucher:AuthorizedVoucher} | {status:"rejected";codes:number[]}) => Promise<void>;
}

export async function authorizeOrReconcile(params: {
  key: Pick<InvoiceSnapshot,"pointOfSale"|"invoiceType">;
  client: FiscalClient;
  store: AttemptStore;
  reconcileOnly?: boolean;
  retryReserved?: boolean;
}) {
  const { client, store } = params;
  // A resumed request never asks for a new number when the original is unresolved.
  const existing = await store.getOpenOrAuthorized();
  if (existing?.state === "AUTHORIZED") return { status: "authorized" as const };
  let attempt:Attempt;
  if (existing && existing.state !== "RESERVED") {
    const result = await client.consult(existing.snapshot);
    if (result.status === "authorized") {
      await store.finish(existing.id,result);
      return {status:"authorized" as const};
    }
    // Only an explicitly requested retry may send the immutable original number.
    // Both ARCA absence (602) and last-authorized N-1 are required, then DB CAS.
    if (!params.retryReserved || !store.reclaim || await client.lastAuthorized(existing.snapshot) !== existing.snapshot.number - 1
      || !await store.reclaim(existing.id)) return {status:"uncertain" as const};
    attempt=existing;
  } else {
    if (params.reconcileOnly || (params.retryReserved && !existing)) return {status:"uncertain" as const};
    attempt = existing ?? await store.reserve(await client.lastAuthorized(params.key) + 1);
    if (params.retryReserved && (await client.consult(attempt.snapshot)).status !== "not_found") return {status:"uncertain" as const};
    if (params.retryReserved && await client.lastAuthorized(attempt.snapshot) !== attempt.snapshot.number - 1) return {status:"uncertain" as const};
    if (attempt.state !== "RESERVED" || !await store.claim(attempt.id)) return {status:"uncertain" as const};
  }
  try {
    const result = await client.submit(attempt.snapshot);
    if(result.status==="authorized"){
      // The response can say Reproceso or be an existing number. Independently compare
      // its complete saved fiscal payload before recording a CAE for this sale.
      const checked=await client.consult(attempt.snapshot);
      if(checked.status!=="authorized" || checked.voucher.cae!==result.voucher.cae || checked.voucher.expiresOn!==result.voucher.expiresOn)
        throw new Error("El CAE no pudo confirmarse con la consulta del comprobante.");
      await store.finish(attempt.id,checked);
    }else await store.finish(attempt.id,result);
    return {status:result.status};
  } catch {
    // Unknown result, malformed reply, transport failure or CAE not saved. Never REJECTED.
    // If even this update fails, the persistent IN_FLIGHT reservation still blocks duplicate emission.
    await store.markUncertain(attempt.id).catch(() => undefined);
    return {status:"uncertain" as const};
  }
}
