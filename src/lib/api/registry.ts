import { HttpMethod, apiRoutes } from "@/lib/request";
import type {
  AbdmCreateFacilityRequest,
  AbdmCreateFacilityResponse,
  AbdmDocumentSlot,
  AbdmFacilityConfig,
  AbdmFacilityConfigUpdate,
  AbdmFacilityFormOptions,
  AbdmFacilityPrefill,
  AbdmHfrFacility,
  AbdmHfrSearchResult,
  AbdmHfrState,
  AbdmHfrStep,
  AbdmHpidFinishBody,
  AbdmHprPublicRecord,
  AbdmHprState,
  AbdmMasterRow,
  CareGovtOrganization,
  FacilityBridgeActionResponse,
} from "@/lib/careApi";

// TODO(care_abdm_be): still the upstream care-abdm routes; rewire to /api/care_abdm_be/.
export const registryRoutes = apiRoutes({
  /**
   * Host route, not a plug route. The setup page gets only `facilityId` from
   * the URL, so it reads the facility name from Care to show a page header.
   * Source: care_fe/src/types/facility/facilityApi.ts:34-38.
   */
  hostFacility: {
    path: "/api/v1/facility/{facilityId}/",
    method: HttpMethod.GET,
    TResponse: {} as { id: string; name?: string },
  },
  facilityAbdm: {
    path: "/api/abdm/facilities/{facilityId}/abdm",
    method: HttpMethod.GET,
    TResponse: {} as AbdmFacilityConfig,
  },
  updateFacilityAbdm: {
    path: "/api/abdm/facilities/{facilityId}/abdm",
    method: HttpMethod.PUT,
    TRequest: {} as AbdmFacilityConfigUpdate,
    TResponse: {} as AbdmFacilityConfig,
  },
  registerHrpService: {
    path: "/api/abdm/facilities/{facilityId}/abdm/hrp-services",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as FacilityBridgeActionResponse,
  },
  // --- M4 facility side: HFR lookup, search, link, onboarding, facility OTP ---
  hfrLookup: {
    path: "/api/abdm/facilities/{facilityId}/abdm/hfr/lookup",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHfrFacility,
  },
  hfrSearch: {
    path: "/api/abdm/facilities/{facilityId}/abdm/hfr/search",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHfrSearchResult,
  },
  hfrLink: {
    path: "/api/abdm/facilities/{facilityId}/abdm/hfr/link",
    method: HttpMethod.POST,
    TRequest: {} as { facility_id: string },
    TResponse: {} as { config: AbdmFacilityConfig; registry: AbdmHfrFacility },
  },
  hfrOnboarding: {
    path: "/api/abdm/facilities/{facilityId}/abdm/hfr/onboarding",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHfrState,
  },
  // --- "Add a facility" (ADR-016) ---
  facilityFormOptions: {
    path: "/api/abdm/care/facility-form-options",
    method: HttpMethod.GET,
    TResponse: {} as AbdmFacilityFormOptions,
  },
  createFacility: {
    path: "/api/abdm/facilities",
    method: HttpMethod.POST,
    TRequest: {} as AbdmCreateFacilityRequest,
    TResponse: {} as AbdmCreateFacilityResponse,
  },
  hfrSearchForCreate: {
    path: "/api/abdm/hfr/search",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHfrSearchResult,
  },
  hfrPrefill: {
    path: "/api/abdm/hfr/prefill",
    method: HttpMethod.GET,
    TResponse: {} as AbdmFacilityPrefill,
  },
  /** Care's public government organization list (care/emr/api/viewsets/organization.py). */
  govtOrganizations: {
    path: "/api/v1/govt/organization/",
    method: HttpMethod.GET,
    TResponse: {} as { results: CareGovtOrganization[]; count: number },
  },
  govtOrganization: {
    path: "/api/v1/govt/organization/{organizationId}/",
    method: HttpMethod.GET,
    TResponse: {} as CareGovtOrganization,
  },
  hfrOnboardingStep: {
    path: "/api/abdm/facilities/{facilityId}/abdm/hfr/onboarding",
    method: HttpMethod.POST,
    TRequest: {} as { step: AbdmHfrStep; payload: Record<string, unknown> },
    TResponse: {} as AbdmHfrState,
  },
  hfrOtp: {
    path: "/api/abdm/facilities/{facilityId}/abdm/hfr/otp",
    method: HttpMethod.POST,
    TRequest: {} as {
      action: "send" | "validate";
      facility_id: string;
      transaction_id?: string;
      otp?: string;
      source?: string;
      source_id?: string;
    },
    TResponse: {} as {
      transactionId?: string;
      message: string;
      status: string;
    },
  },
  // --- M4 user side: the caller's own HPR ID ---
  hprState: {
    path: "/api/abdm/users/me/abdm/hpr",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHprState,
  },
  hprVerifyId: {
    path: "/api/abdm/users/me/abdm/hpr/verify-id",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHprPublicRecord,
  },
  hprLogin: {
    path: "/api/abdm/users/me/abdm/hpr/login",
    method: HttpMethod.POST,
    TRequest: {} as {
      method: "password" | "aadhaar_otp";
      hpr_id: string;
      password?: string;
    },
    TResponse: {} as AbdmHprState,
  },
  hprLoginVerify: {
    path: "/api/abdm/users/me/abdm/hpr/login/verify",
    method: HttpMethod.POST,
    TRequest: {} as { login_id: string; otp: string },
    TResponse: {} as AbdmHprState,
  },
  hprSessionAction: {
    path: "/api/abdm/users/me/abdm/hpr/session/{action}",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as AbdmHprState,
  },
  hpidCreate: {
    path: "/api/abdm/users/me/abdm/hpr/create/{action}",
    method: HttpMethod.POST,
    TRequest: {} as Partial<AbdmHpidFinishBody> & {
      mobile?: string;
      otp?: string;
    },
    TResponse: {} as AbdmHprState,
  },
  hprRegister: {
    path: "/api/abdm/users/me/abdm/hpr/register",
    method: HttpMethod.POST,
    TRequest: {} as { practitioner: Record<string, unknown> },
    TResponse: {} as AbdmHprState,
  },
  hprRegisterUpdate: {
    path: "/api/abdm/users/me/abdm/hpr/register/update",
    method: HttpMethod.POST,
    TRequest: {} as { practitioner: Record<string, unknown> },
    TResponse: {} as AbdmHprState,
  },
  hprDocuments: {
    path: "/api/abdm/users/me/abdm/hpr/documents",
    method: HttpMethod.GET,
    TResponse: {} as { slots: AbdmDocumentSlot[] },
  },
  hprUploadDocuments: {
    path: "/api/abdm/users/me/abdm/hpr/documents",
    method: HttpMethod.POST,
    TRequest: {} as {
      documents: {
        document_id: number;
        document_type: string;
        fileType: string;
        data: string;
      }[];
    },
    TResponse: {} as Record<string, { status: string; msg: string } | null>,
  },
  hprProfessionalInfo: {
    path: "/api/abdm/users/me/abdm/hpr/professional-info",
    method: HttpMethod.GET,
    TResponse: {} as Record<string, unknown>,
  },
  nhprMasters: {
    path: "/api/abdm/nhpr/masters/{kind}",
    method: HttpMethod.GET,
    TResponse: {} as { results: AbdmMasterRow[] },
  },
});
