import { HttpMethod, apiRoutes } from "@/lib/request";
import type {
  AbdmCareContextState,
  AbdmConsentSummary,
  AbdmDataRequestSummary,
  AbdmOutboundSummary,
} from "@/lib/careApi";

// TODO(care_abdm_be): still the upstream care-abdm routes; rewire to /api/care_abdm_be/.
export const hipRoutes = apiRoutes({
  // --- M2: encounter care context, SMS deep link, consents ---
  encounterCareContext: {
    path: "/api/abdm/encounters/{encounterId}/care-context",
    method: HttpMethod.GET,
    TResponse: {} as AbdmCareContextState,
  },
  encounterCareContextLink: {
    path: "/api/abdm/encounters/{encounterId}/care-context/link",
    method: HttpMethod.POST,
    TRequest: {} as { items?: string[]; all?: boolean },
    TResponse: {} as AbdmCareContextState,
  },
  shareItemAction: {
    path: "/api/abdm/encounters/{encounterId}/share-items/{itemId}/{action}",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as AbdmCareContextState,
  },
  patientSmsLink: {
    path: "/api/abdm/patients/{patientId}/abha/sms-link",
    method: HttpMethod.POST,
    TRequest: {} as { facility_id: string },
    TResponse: {} as AbdmOutboundSummary,
  },
  patientConsents: {
    path: "/api/abdm/patients/{patientId}/abha/consents",
    method: HttpMethod.GET,
    TResponse: {} as {
      consents: AbdmConsentSummary[];
      dataRequests: AbdmDataRequestSummary[];
    },
  },
});
