import { BE } from "@/lib/api/be";
import type { AbdmAdminOverview, AbdmBridgeState } from "@/lib/careApi";
import { HttpMethod, apiRoutes } from "@/lib/request";

/** The ABDM admin dashboard (superuser): `/api/care_abdm_be/admin/`. */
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
});
