import { BE } from "@/lib/api/be";
import type {
  AbdmAdminOverview,
  AbdmBridgeState,
  AbdmCallbackDetail,
  AbdmCallbackSummary,
  FacilityBridgeActionResponse,
} from "@/lib/careApi";
import { HttpMethod, apiRoutes } from "@/lib/request";

/**
 * The ABDM admin dashboard (superuser): `/api/care_abdm_be/admin/` (care_abdm_be branch
 * abdm-dev-explorer). The backend answers the upstream dashboard's shapes; only paths change.
 */
const ADMIN = `${BE}/admin`;

export const adminRoutes = apiRoutes({
  bridge: {
    path: `${ADMIN}/bridge/`,
    method: HttpMethod.GET,
    TResponse: {} as AbdmBridgeState,
  },
  bridgeRegisterUrl: {
    path: `${ADMIN}/bridge/register_url/`,
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as AbdmBridgeState,
  },
  adminOverview: {
    path: `${ADMIN}/overview/`,
    method: HttpMethod.GET,
    TResponse: {} as AbdmAdminOverview,
  },
  callbacks: {
    path: `${ADMIN}/callbacks/`,
    method: HttpMethod.GET,
    TResponse: {} as { results: AbdmCallbackSummary[] },
  },
  callback: {
    path: `${ADMIN}/callbacks/{callbackId}/`,
    method: HttpMethod.GET,
    TResponse: {} as AbdmCallbackDetail,
  },
});

/** Kept for type users of the upstream bridge action shape. */
export type { FacilityBridgeActionResponse };
