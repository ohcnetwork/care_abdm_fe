/**
 * M2 (HIP): `/api/care_abdm_be/hip/`.
 *
 * care_abdm_be keeps one care context per encounter (`v1:encounter:<id>`), offered for every HI
 * type the encounter has records for; `linked_hi_types` is the part ABDM already holds. The
 * encounter screens were written for per-record "share items", so the adapter shows one row per
 * HI type and links the whole encounter (the backend has no per-record selection or exclusion).
 *
 * The encounter state is assembled from four reads: the care context, the facility's HIP
 * registration (registry), the patient's ABHA (identity) and the latest link token.
 */
import { HIP, IDENTITY, REGISTRY, to } from "@/lib/api/be";
import type {
  AbdmCareContextState,
  AbdmCareContextStatus,
  AbdmFailureBlock,
  AbdmShareItem,
  AbdmShareItemStatus,
} from "@/lib/careApi";
import { requireFacility } from "@/lib/facility";
import {
  HttpMethod,
  type PreparedCall,
  apiRoutes,
  request,
} from "@/lib/request";

// ---- care_abdm_be shapes ---------------------------------------------------------------------

export type BeCareContextStatus =
  "staged" | "waiting" | "linking" | "linked" | "failed";

/** `CareContextSpec` */
export type BeCareContext = {
  id: string;
  reference: string;
  display: string;
  hi_types: string[];
  linked_hi_types: string[];
  status: BeCareContextStatus;
  source: "hip" | "user" | "";
  patient: string | null;
  encounter: string | null;
  abha_address: string;
  linked_at: string | null;
  notified_at: string | null;
  attempts: number;
  next_attempt_at: string | null;
  last_error: string;
  created_date: string | null;
};

/** `LinkTokenSpec` (never the token itself) */
export type BeLinkToken = {
  id: string;
  abha_address: string;
  hip_id: string;
  status: "requested" | "active" | "failed" | "expired";
  expires_at: string | null;
  requested_at: string | null;
  blocked_until: string | null;
  error_code: string;
  last_error: string;
};

/** `HipConsentSpec`: a consent another facility (HIU) holds for this facility's records. */
export type BeHipConsent = {
  id: string;
  consent_id: string;
  status: string;
  hip_id: string;
  hiu_id: string;
  hiu_name: string;
  abha_address: string;
  patient: string | null;
  purpose: { code?: string; text?: string };
  hi_types: string[];
  care_contexts: { patientReference?: string; careContextReference?: string }[];
  date_from: string | null;
  date_to: string | null;
  data_erase_at: string | null;
  created_date: string | null;
};

/** `HipDataRequestSpec`: one health-information request under a consent, and its transfer. */
export type BeHipDataRequest = {
  id: string;
  transaction_id: string;
  consent_id: string;
  status: string;
  date_from: string | null;
  date_to: string | null;
  entries: {
    careContextReference?: string;
    hiType?: string;
    hiStatus?: string;
    description?: string;
  }[];
  pages: number;
  error_code: string;
  last_error: string;
  transferred_at: string | null;
  created_date: string | null;
};

/** `AbdmFacilitySpec` (registry), the part M2/M3 read. */
export type BeFacilityRegistration = {
  id: string;
  hfr_id: string;
  hfr_name: string;
  hip_id: string;
  hiu_id: string;
  is_hip: boolean;
  is_hiu: boolean;
  status: string;
  last_error: string;
};

export type Results<T> = { results: T[] };

// ---- shared reads ------------------------------------------------------------------------------

/** GET a care_abdm_be route with the facility added; used inside transforms. */
export function beGet<T>(path: string, query: Record<string, string> = {}) {
  return request(
    { path, method: HttpMethod.GET, TResponse: {} as T },
    { queryParams: { ...query, facility: requireFacility() }, silent: true },
  );
}

/** The facility's ABDM registration, or null when it is not linked (or cannot be read). */
export async function facilityRegistration(): Promise<BeFacilityRegistration | null> {
  try {
    const r = await beGet<Results<BeFacilityRegistration>>(
      `${REGISTRY}/facility/`,
    );
    return r.results[0] ?? null;
  } catch {
    return null;
  }
}

export type PatientAbhaBrief = {
  id: string;
  abha_number: string | null;
  abha_address: string | null;
};

/** The patient's ABHA at this facility (identity), or null. */
export async function patientAbha(
  patientId?: string | null,
): Promise<PatientAbhaBrief | null> {
  if (!patientId) return null;
  try {
    const r = await beGet<Results<PatientAbhaBrief>>(
      `${IDENTITY}/abha_number/`,
      { patient: patientId },
    );
    return r.results[0] ?? null;
  } catch {
    return null;
  }
}

async function linkTokens(patientId?: string | null): Promise<BeLinkToken[]> {
  if (!patientId) return [];
  try {
    const r = await beGet<Results<BeLinkToken>>(`${HIP}/link_token/`, {
      patient: patientId,
    });
    return r.results;
  } catch {
    return [];
  }
}

// ---- mapping into the screens' shapes ----------------------------------------------------------

export const isFuture = (at?: string | null) =>
  !!at && new Date(at).getTime() > Date.now();

const STATUS: Record<BeCareContextStatus, AbdmCareContextStatus> = {
  staged: "pending",
  waiting: "link_requested",
  linking: "link_requested",
  linked: "linked",
  failed: "failed",
};

/** One plain failure the desk reads, from the context's own error or the link token's block. */
function failureFor(
  context: BeCareContext | null,
  token: BeLinkToken | null,
): AbdmFailureBlock {
  if (context?.status === "linked") return null;
  if (token && isFuture(token.blocked_until)) {
    return {
      code: token.error_code,
      action: "link",
      retry: "after",
      retryAt: token.blocked_until,
      what: token.last_error || "ABDM paused link tokens for this ABHA.",
      nextStep: "",
      detail: "",
      supportReference: "",
    };
  }
  if (context && (context.status === "failed" || context.last_error)) {
    const retrying = isFuture(context.next_attempt_at);
    return {
      code: "",
      action: "link",
      retry: retrying ? "after" : "now",
      retryAt: retrying ? context.next_attempt_at : null,
      what: context.last_error || "Linking failed.",
      nextStep: "",
      detail: "",
      supportReference: "",
    };
  }
  if (token?.status === "failed") {
    return {
      code: token.error_code,
      action: "link",
      retry: "now",
      retryAt: null,
      what: token.last_error || "ABDM refused the link token.",
      nextStep: "",
      detail: "",
      supportReference: "",
    };
  }
  return null;
}

function shareItems(context: BeCareContext | null): AbdmShareItem[] {
  if (!context) return [];
  const pending: AbdmShareItemStatus =
    context.status === "failed"
      ? "failed"
      : context.status === "staged"
        ? "staged"
        : "queued";
  return context.hi_types.map((hiType) => {
    const linked = context.linked_hi_types.includes(hiType);
    return {
      id: `${context.id}:${hiType}`,
      hiType,
      sourceModel: "encounter",
      sourceId: 0,
      label: context.display,
      status: linked ? "linked" : pending,
      attempts: linked ? 0 : context.attempts,
      nextAttemptAt: linked ? null : context.next_attempt_at,
      linkedAt: linked ? context.linked_at : null,
      requestId: "",
      failure: null,
    };
  });
}

/** The encounter screens' state, plus the care_abdm_be rows behind it. */
export type EncounterCareContextState = AbdmCareContextState & {
  be: {
    patientId: string | null;
    careContext: BeCareContext | null;
    linkToken: BeLinkToken | null;
    registration: BeFacilityRegistration | null;
    abhaNumberId: string | null;
  };
};

async function encounterState(
  rows: Results<BeCareContext>,
  call: PreparedCall,
): Promise<EncounterCareContextState> {
  const context = rows.results[0] ?? null;
  const patientId =
    context?.patient ?? (call.query.patient as string | undefined) ?? null;
  const [registration, abha, tokens] = await Promise.all([
    facilityRegistration(),
    patientAbha(patientId),
    linkTokens(patientId),
  ]);
  const token = tokens[0] ?? null;
  return {
    facilityConfigured: Boolean(registration?.hip_id),
    patientAbhaAddress: abha?.abha_address || context?.abha_address || "",
    patientAbhaNumber: abha?.abha_number ?? "",
    linkToken: token
      ? {
          status: token.status === "expired" ? "failed" : token.status,
          expiresAt: token.expires_at,
          errorCode: token.error_code,
        }
      : null,
    careContext: context
      ? {
          referenceNumber: context.reference,
          display: context.display,
          hiTypes: context.hi_types,
          status: STATUS[context.status],
          linkedVia: context.source,
          linkedAt: context.linked_at,
          notifiedAt: context.notified_at,
          errorCode: context.hi_types.length ? "" : "NO_RECORDS",
          errorMessage: context.last_error,
        }
      : null,
    failure: failureFor(context, token),
    activity: [],
    shareItems: shareItems(context),
    encounterClosed: false,
    be: {
      patientId,
      careContext: context,
      linkToken: token,
      registration,
      abhaNumberId: abha?.id ?? null,
    },
  };
}

// ---- routes ------------------------------------------------------------------------------------

export const hipRoutes = apiRoutes({
  /** Pass `queryParams: { patient }` too: a visit with no care context yet still shows the ABHA. */
  encounterCareContext: {
    path: `${HIP}/care_contexts/?encounter={encounterId}`,
    method: HttpMethod.GET,
    TResponse: {} as EncounterCareContextState,
    prepare: (call) =>
      to(`${HIP}/care_contexts/`, {
        map: () => ({ encounter: call.pathParams.encounterId }),
      })(call),
    transform: encounterState,
  },
  /** Link now: the encounter's context (`hip/v3/link/carecontext`). */
  encounterCareContextLink: {
    path: `${HIP}/care_contexts/link/?encounter={encounterId}`,
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as Results<BeCareContext>,
    prepare: (call) =>
      to(`${HIP}/care_contexts/link/`, {
        map: () => ({ encounter: call.pathParams.encounterId }),
      })(call),
  },
  /** Link every unlinked context of the patient at this facility. */
  patientCareContextsLink: {
    path: `${HIP}/care_contexts/link/`,
    method: HttpMethod.POST,
    TRequest: {} as { patient: string },
    TResponse: {} as Results<BeCareContext>,
    prepare: to(`${HIP}/care_contexts/link/`),
  },
  /** Context notify: tell ABDM the linked context's current HI types. */
  careContextNotify: {
    path: `${HIP}/care_contexts/notify/`,
    method: HttpMethod.POST,
    TRequest: {} as { care_context: string },
    TResponse: {} as BeCareContext,
    prepare: to(`${HIP}/care_contexts/notify/`),
  },
  /** ABDM SMS to the patient that records were linked (`sms/notify2`). */
  patientSmsNotify: {
    path: `${HIP}/care_contexts/sms_notify/`,
    method: HttpMethod.POST,
    TRequest: {} as { patient: string },
    TResponse: {} as { detail: string },
    prepare: to(`${HIP}/care_contexts/sms_notify/`),
  },
  /** `queryParams: { patient, encounter, status }` */
  careContexts: {
    path: `${HIP}/care_contexts/`,
    method: HttpMethod.GET,
    TResponse: {} as Results<BeCareContext>,
    prepare: to(`${HIP}/care_contexts/`),
  },
  /** `queryParams: { patient }` */
  linkTokens: {
    path: `${HIP}/link_token/`,
    method: HttpMethod.GET,
    TResponse: {} as Results<BeLinkToken>,
    prepare: to(`${HIP}/link_token/`),
  },
  generateLinkToken: {
    path: `${HIP}/link_token/generate/`,
    method: HttpMethod.POST,
    TRequest: {} as { patient: string },
    TResponse: {} as BeLinkToken,
    prepare: to(`${HIP}/link_token/generate/`),
  },
  /** Consents ABDM notified this HIP of; `queryParams: { patient }` to narrow. */
  hipConsents: {
    path: `${HIP}/consents/`,
    method: HttpMethod.GET,
    TResponse: {} as Results<BeHipConsent>,
    prepare: to(`${HIP}/consents/`),
  },
  /** Health-information requests and their transfer; `queryParams: { consent }` (artefact id). */
  hipDataRequests: {
    path: `${HIP}/data_requests/`,
    method: HttpMethod.GET,
    TResponse: {} as Results<BeHipDataRequest>,
    prepare: to(`${HIP}/data_requests/`),
  },
});
