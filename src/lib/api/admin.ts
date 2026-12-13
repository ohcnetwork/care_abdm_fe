import { HttpMethod, apiRoutes } from "@/lib/request";
import type {
  AbdmAdminOverview,
  AbdmBridgeState,
  AbdmCallbackDetail,
  AbdmCallbackSummary,
  AbdmProfileShare,
} from "@/lib/careApi";

// TODO(care_abdm_be): still the upstream care-abdm routes; rewire to /api/care_abdm_be/.
export const adminRoutes = apiRoutes({
  gatewayStatus: {
    path: "/api/abdm/gateway/status",
    method: HttpMethod.GET,
    TResponse: {} as {
      ok: boolean;
      token_prefix?: string;
      status_code?: number;
      request_id?: string;
    },
  },
  // --- instance bridge (1 per clientId) and facility setup ---
  bridge: {
    path: "/api/abdm/bridge",
    method: HttpMethod.GET,
    TResponse: {} as AbdmBridgeState,
  },
  bridgeRegisterUrl: {
    path: "/api/abdm/bridge/register-url",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as AbdmBridgeState,
  },
  adminOverview: {
    path: "/api/abdm/admin/overview",
    method: HttpMethod.GET,
    TResponse: {} as AbdmAdminOverview,
  },
  // --- M1 Scan and Share: front desk inbox ---
  profileShares: {
    path: "/api/abdm/facilities/{facilityId}/abdm/profile-shares",
    method: HttpMethod.GET,
    TResponse: {} as { results: AbdmProfileShare[] },
  },
  profileShare: {
    path: "/api/abdm/facilities/{facilityId}/abdm/profile-shares/{shareId}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmProfileShare,
  },
  dismissProfileShare: {
    path: "/api/abdm/facilities/{facilityId}/abdm/profile-shares/{shareId}/dismiss",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as AbdmProfileShare,
  },
  // --- M2 step 2: callback probe ---
  callbacks: {
    path: "/api/abdm/callbacks",
    method: HttpMethod.GET,
    TResponse: {} as { results: AbdmCallbackSummary[] },
  },
  callback: {
    path: "/api/abdm/callbacks/{callbackId}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmCallbackDetail,
  },
});
