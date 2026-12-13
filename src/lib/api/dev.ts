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

// TODO(care_abdm_be): still the upstream care-abdm routes; rewire to /api/care_abdm_be/.
export const devRoutes = apiRoutes({
  // --- Developer explorer (ADR-018): read-only; ABDM_DEVELOPER_MODE=true and a Care login ---
  devStatus: {
    path: "/api/abdm/dev/status",
    method: HttpMethod.GET,
    TResponse: {} as AbdmDevStatus,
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
