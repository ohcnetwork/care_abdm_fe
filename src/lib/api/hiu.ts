import { HttpMethod, apiRoutes } from "@/lib/request";
import type {
  AbdmConsentRequestCreate,
  AbdmFetchedRecordDetail,
  AbdmHiuState,
  AbdmProvider,
} from "@/lib/careApi";

// TODO(care_abdm_be): still the upstream care-abdm routes; rewire to /api/care_abdm_be/.
export const hiuRoutes = apiRoutes({
  // --- M3 (HIU): consent requests, fetched records, provider search ---
  consentRequests: {
    path: "/api/abdm/patients/{patientId}/abha/consent-requests",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHiuState,
  },
  createConsentRequest: {
    path: "/api/abdm/patients/{patientId}/abha/consent-requests",
    method: HttpMethod.POST,
    TRequest: {} as AbdmConsentRequestCreate,
    TResponse: {} as AbdmHiuState,
  },
  consentRequestAction: {
    path: "/api/abdm/patients/{patientId}/abha/consent-requests/{requestId}/{action}",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as AbdmHiuState,
  },
  fetchedRecord: {
    path: "/api/abdm/patients/{patientId}/abha/records/{recordId}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmFetchedRecordDetail,
  },
  providers: {
    path: "/api/abdm/providers",
    method: HttpMethod.GET,
    TResponse: {} as { results: AbdmProvider[] },
  },
});
