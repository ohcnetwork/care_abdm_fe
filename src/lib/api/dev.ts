import { BE } from "@/lib/api/be";
import { HttpMethod, type PreparedCall, apiRoutes } from "@/lib/request";

const DEV = `${BE}/dev`;

/** The facility the explorer is scoped to: its own `?facility=`, else none (superuser view). */
export function devScopeFacility(): string | undefined {
  return (
    new URLSearchParams(window.location.search).get("facility") ?? undefined
  );
}

const scoped =
  (path: string) =>
  (call: PreparedCall): PreparedCall => {
    const resolved = path.replace(/\{(\w+)\}/g, (_, k: string) =>
      encodeURIComponent(call.pathParams[k] ?? ""),
    );
    const facility =
      (call.query.facility as string | undefined) ?? devScopeFacility();
    return {
      ...call,
      path: resolved,
      pathParams: {},
      query: facility ? { ...call.query, facility } : call.query,
    };
  };
import type {
  AbdmDevCallback,
  AbdmDevExchangeDetail,
  AbdmDevExchangeList,
  AbdmDevInboundList,
  AbdmDevReadiness,
  AbdmDevStatus,
  AbdmDevTable,
  AbdmDevTableRow,
  AbdmDevTableRows,
} from "@/lib/careApi";

/**
 * The developer explorer: `/api/care_abdm_be/dev/` (care_abdm_be branch abdm-dev-explorer).
 * The backend answers the upstream explorer's shapes, so only paths change here.
 *
 * Scope: a superuser sees every facility; a facility's ABDM manager (can_manage_abdm_facility)
 * sees only that facility, so every call carries `facility` when the explorer was opened for one
 * (`?facility=` on the explorer page, which `devPath` adds from facility screens).
 */
export const devRoutes = apiRoutes({
  // --- Developer explorer (ADR-018): read-only; ABDM_DEVELOPER_MODE=true and a Care login ---
  devStatus: {
    path: `${DEV}/status/`,
    prepare: scoped(`${DEV}/status/`),
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevStatus,
  },
  devExchanges: {
    path: `${DEV}/exchanges/`,
    prepare: scoped(`${DEV}/exchanges/`),
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevExchangeList,
  },
  devExchange: {
    path: `${DEV}/exchanges/{requestId}/`,
    prepare: scoped(`${DEV}/exchanges/{requestId}/`),
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevExchangeDetail,
  },
  devInbound: {
    path: `${DEV}/inbound/`,
    prepare: scoped(`${DEV}/inbound/`),
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevInboundList,
  },
  devCallback: {
    path: `${DEV}/callbacks/{callbackId}/`,
    prepare: scoped(`${DEV}/callbacks/{callbackId}/`),
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevCallback,
  },
  devTables: {
    path: `${DEV}/tables/`,
    prepare: scoped(`${DEV}/tables/`),
    method: HttpMethod.GET,
    TResponse: {} as { tables: AbdmDevTable[] },
  },
  devTableRows: {
    path: `${DEV}/tables/{name}/`,
    prepare: scoped(`${DEV}/tables/{name}/`),
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevTableRows,
  },
  devTableRow: {
    path: `${DEV}/tables/{name}/{rowId}/`,
    prepare: scoped(`${DEV}/tables/{name}/{rowId}/`),
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevTableRow,
  },
  devReadiness: {
    path: `${DEV}/readiness/`,
    prepare: scoped(`${DEV}/readiness/`),
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevReadiness,
  },
});
