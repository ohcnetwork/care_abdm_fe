import { HttpMethod, apiRoutes } from "@/lib/request";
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
 * The developer explorer (exchanges, inbound callbacks, tables, readiness) has no care_abdm_be
 * API yet: the backend keeps AbdmRequest / AbdmCallback and `manage.py abdm_readiness`, but
 * serves none of it over HTTP. `devStatus` answers "off" without a request, so every explorer
 * entry point (the developer page, DevFooter on patient/encounter/profile screens) stays hidden.
 * Give these routes `prepare`s once the backend serves them.
 */
export const devRoutes = apiRoutes({
  // --- Developer explorer (ADR-018): read-only; ABDM_DEVELOPER_MODE=true and a Care login ---
  devStatus: {
    path: "/api/abdm/dev/status",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevStatus,
    offline: (): AbdmDevStatus => ({
      enabled: false,
      setting: "care_abdm_be has no developer API",
      redaction: "",
    }),
  },
  devExchanges: {
    path: "/api/abdm/dev/exchanges",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevExchangeList,
  },
  devExchange: {
    path: "/api/abdm/dev/exchanges/{requestId}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevExchangeDetail,
  },
  devInbound: {
    path: "/api/abdm/dev/inbound",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevInboundList,
  },
  devCallback: {
    path: "/api/abdm/dev/callbacks/{callbackId}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevCallback,
  },
  devTables: {
    path: "/api/abdm/dev/tables",
    method: HttpMethod.GET,
    TResponse: {} as { tables: AbdmDevTable[] },
  },
  devTableRows: {
    path: "/api/abdm/dev/tables/{name}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevTableRows,
  },
  devTableRow: {
    path: "/api/abdm/dev/tables/{name}/{rowId}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevTableRow,
  },
  devReadiness: {
    path: "/api/abdm/dev/readiness",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevReadiness,
  },
});
