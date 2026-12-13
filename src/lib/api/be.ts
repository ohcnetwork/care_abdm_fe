/**
 * Helpers for mapping the screens' calls onto care_abdm_be (`/api/care_abdm_be/<milestone>/...`).
 * Every desk call names its facility: `facility` in the body for POST, in the query for GET.
 */
import { requireFacility } from "@/lib/facility";
import { HttpMethod, type PreparedCall, request } from "@/lib/request";

export const BE = "/api/care_abdm_be";
export const IDENTITY = `${BE}/identity`;
export const REGISTRY = `${BE}/registry`;
export const HIP = `${BE}/hip`;
export const HIU = `${BE}/hiu`;

type Body = Record<string, unknown>;

/**
 * Builds a `prepare` that sends the call to `path` (which may use `{param}`s from the call's
 * pathParams or body) with the facility added. `map` turns the screen's body into the BE body.
 */
export function to(
  path: string | ((call: PreparedCall) => string),
  opts: {
    method?: HttpMethod;
    map?: (body: Body, call: PreparedCall) => Body;
    /** Read the facility from here instead of the URL (body key or pathParam). */
    facilityFrom?: string;
  } = {},
) {
  return (call: PreparedCall): PreparedCall => {
    const method = opts.method ?? call.method;
    const src = (call.body ?? {}) as Body;
    const explicit =
      (opts.facilityFrom &&
        ((src[opts.facilityFrom] as string | undefined) ??
          call.pathParams[opts.facilityFrom])) ||
      call.pathParams.facilityId ||
      (call.query.facility as string | undefined);
    const facility = requireFacility(explicit || undefined);
    const mapped = opts.map ? opts.map(src, call) : src;
    const resolved = (typeof path === "function" ? path(call) : path).replace(
      /\{(\w+)\}/g,
      (_, k: string) =>
        encodeURIComponent(String(call.pathParams[k] ?? src[k] ?? "")),
    );
    if (method === HttpMethod.GET) {
      return {
        ...call,
        path: resolved,
        method,
        pathParams: {},
        query: { ...call.query, ...(mapped as object), facility },
        body: undefined,
      };
    }
    return {
      ...call,
      path: resolved,
      method,
      pathParams: {},
      body: { ...mapped, facility },
    };
  };
}

/** GET a host (CARE core) resource from inside a transform. */
export function careGet<T>(path: string): Promise<T> {
  return request({ path, method: HttpMethod.GET, TResponse: {} as T });
}

/** ISO date (yyyy-mm-dd) to the dd-mm-yyyy ABHA uses in its profiles. */
export const isoToDmy = (iso?: string | null) => {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
};
