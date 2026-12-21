/**
 * M3 (HIU): `/api/care_abdm_be/hiu/`.
 *
 * The "Records from other facilities" card reads one state per patient (`AbdmHiuState`). It is
 * assembled from the patient's consent requests (each with its artefacts and their
 * health-information requests), the records received for the patient, the facility's HIU
 * registration and the patient's ABHA. Purposes, HI types and the defaults are care_abdm_be's
 * (`ConsentRequestCreateSpec`); the server applies them again.
 */
import { HIU, to } from "@/lib/api/be";
import {
  type Results,
  beGet,
  facilityRegistration,
  patientAbha,
} from "@/lib/api/hip";
import type {
  AbdmConsentArtefact,
  AbdmConsentRequest,
  AbdmConsentRequestCreate,
  AbdmConsentRequestStatus,
  AbdmFailureBlock,
  AbdmFetchRequest,
  AbdmFetchStatus,
  AbdmFetchedRecord,
  AbdmFetchedRecordDetail,
  AbdmHiuState,
  AbdmProvider,
} from "@/lib/careApi";
import { HttpMethod, apiRoutes } from "@/lib/request";

// ---- care_abdm_be shapes ---------------------------------------------------------------------

export type BeHiRequestStatus =
  | "requested"
  | "acknowledged"
  | "receiving"
  | "received"
  | "partial"
  | "failed";

/** `HealthInformationRequestSpec` */
export type BeHiRequest = {
  id: string;
  transaction_id: string | null;
  status: BeHiRequestStatus;
  date_from: string | null;
  date_to: string | null;
  pages_expected: number;
  pages_received: number[];
  entries: {
    careContextReference?: string;
    hiStatus?: "OK" | "ERRORED";
    description?: string;
  }[];
  deadline_at: string | null;
  received_at: string | null;
  error_code: string;
  last_error: string;
  created_date: string | null;
};

/** `ConsentArtefactSpec` */
export type BeArtefact = {
  id: string;
  artefact_id: string;
  consent_request: string | null;
  status: "GRANTED" | "REVOKED" | "EXPIRED" | "DENIED";
  /** When `status` last changed: the grant, then the revoke, expiry or denial. */
  status_changed_at: string | null;
  active: boolean;
  /** The granted purpose code (from the artefact itself). */
  purpose: string;
  hip_id: string;
  hip_name: string;
  hi_types: string[];
  care_contexts: { patientReference?: string; careContextReference?: string }[];
  access_mode: string;
  date_from: string | null;
  date_to: string | null;
  data_erase_at: string | null;
  fetched_at: string | null;
  error_code: string;
  last_error: string;
  hi_requests: BeHiRequest[];
};

export type BeConsentRequestStatus =
  | "pending"
  | "REQUESTED"
  | "GRANTED"
  | "DENIED"
  | "EXPIRED"
  | "REVOKED"
  | "failed";

/** `ConsentRequestSpec` */
export type BeConsentRequest = {
  id: string;
  consent_request_id: string | null;
  status: BeConsentRequestStatus;
  patient: string | null;
  patient_name: string;
  abha_address: string;
  abha_number: string;
  hiu_id: string;
  requester: string | null;
  requester_name: string;
  purpose: string;
  hi_types: string[];
  date_from: string | null;
  date_to: string | null;
  data_erase_at: string | null;
  hip_id: string;
  hip_name: string;
  reason: string;
  decided_at: string | null;
  status_checked_at: string | null;
  error_code: string;
  last_error: string;
  artefacts: BeArtefact[];
  created_date: string | null;
};

/** `HealthRecordSpec`; `bundle` only on retrieve, and only until erased. */
export type BeHealthRecord = {
  id: string;
  patient: string | null;
  artefact: string | null; // the artefact id (ABDM's), not our row id
  hip_id: string;
  hip_name: string;
  care_context_reference: string;
  hi_type: string;
  title: string;
  authored_at: string | null;
  resource_count: number;
  checksum_ok: boolean;
  available: boolean;
  erase_at: string | null;
  erased_at: string | null;
  created_date: string | null;
  bundle: Record<string, unknown> | null;
};

export type BeProvider = {
  id: string;
  name: string;
  is_hip: boolean | null;
  facility_type?: string | null;
  city?: string | null;
};

// ---- care_abdm_be's request vocabulary -------------------------------------------------------

export const PURPOSES: { code: string; text: string }[] = [
  { code: "CAREMGT", text: "Care Management" },
  { code: "BTG", text: "Break the Glass" },
  { code: "PUBHLTH", text: "Public Health" },
  { code: "HPAYMT", text: "Healthcare Payment" },
  { code: "DSRCH", text: "Disease Specific Healthcare Research" },
  { code: "PATRQT", text: "Self Requested" },
];

export const HI_TYPES = [
  "OPConsultation",
  "Prescription",
  "DischargeSummary",
  "DiagnosticReport",
  "ImmunizationRecord",
  "HealthDocumentRecord",
  "WellnessRecord",
  "Invoice",
];

const DEFAULT_HI_TYPES = HI_TYPES.filter((h) => h !== "Invoice");

function defaults(): AbdmHiuState["defaults"] {
  const now = new Date();
  const yearAgo = new Date(now);
  yearAgo.setFullYear(now.getFullYear() - 1);
  const erase = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
  return {
    purposeCode: "CAREMGT",
    hiTypes: DEFAULT_HI_TYPES,
    dateFrom: yearAgo.toISOString(),
    dateTo: now.toISOString(),
    dataEraseAt: erase.toISOString(),
  };
}

// ---- mapping into the screens' shapes ----------------------------------------------------------

const failure = (code: string, what: string): AbdmFailureBlock =>
  what || code
    ? {
        code,
        action: "",
        retry: "now",
        retryAt: null,
        what: what || code,
        nextStep: "",
        detail: "",
        supportReference: "",
      }
    : null;

const FETCH_STATUS: Record<BeHiRequestStatus, AbdmFetchStatus> = {
  requested: "requested",
  acknowledged: "acknowledged",
  receiving: "acknowledged",
  received: "received",
  partial: "partial",
  failed: "failed",
};

export type HiuFetchRequest = AbdmFetchRequest & {
  /** care_abdm_be's own status (adds `receiving`). */
  beStatus: BeHiRequestStatus;
  dateFrom: string | null;
  dateTo: string | null;
};

function toFetch(r: BeHiRequest): HiuFetchRequest {
  const created = r.created_date ?? new Date().toISOString();
  return {
    id: r.id,
    transactionId: r.transaction_id ?? "",
    status: FETCH_STATUS[r.status] ?? "requested",
    beStatus: r.status,
    requestedAt: created,
    // No deadline yet means the gateway has not answered; give it the default 30 minutes.
    deadlineAt:
      r.deadline_at ??
      new Date(new Date(created).getTime() + 30 * 60 * 1000).toISOString(),
    acknowledgedAt: null,
    receivedAt: r.received_at,
    pages: r.pages_expected
      ? `${r.pages_received.length}/${r.pages_expected}`
      : String(r.pages_received.length),
    entries: r.entries.map((e) => ({
      careContextReference: e.careContextReference ?? "",
      hiStatus: e.hiStatus ?? "ERRORED",
      description: e.description ?? "",
    })),
    requestId: "",
    failure: r.status === "failed" ? failure(r.error_code, r.last_error) : null,
    dateFrom: r.date_from,
    dateTo: r.date_to,
  };
}

function toRecord(r: BeHealthRecord): AbdmFetchedRecord {
  return {
    id: r.id,
    careContextReference: r.care_context_reference,
    hiType: r.hi_type,
    title: r.title,
    authoredAt: r.authored_at,
    hipId: r.hip_id,
    hipName: r.hip_name,
    checksumOk: r.checksum_ok,
    resourceCount: r.resource_count,
    receivedAt: r.created_date ?? "",
    eraseAt: r.erase_at,
    erasedAt: r.erased_at,
    available: r.available,
  };
}

/** One artefact: what the patient actually granted, which can differ from what was asked. */
export type HiuArtefact = Omit<AbdmConsentArtefact, "fetches"> & {
  accessMode: string;
  purposeCode: string;
  statusChangedAt: string | null;
  fetches: HiuFetchRequest[];
};

function toArtefact(a: BeArtefact, records: BeHealthRecord[]): HiuArtefact {
  return {
    id: a.id,
    artefactId: a.artefact_id,
    status: a.status,
    live: a.active,
    hipId: a.hip_id,
    hipName: a.hip_name,
    hiTypes: a.hi_types,
    careContextReferences: a.care_contexts
      .map((c) => c.careContextReference ?? "")
      .filter(Boolean),
    dateFrom: a.date_from,
    dateTo: a.date_to,
    dataEraseAt: a.data_erase_at,
    fetchedAt: a.fetched_at,
    failure: failure(a.error_code, a.last_error),
    fetches: a.hi_requests.map(toFetch),
    records: records.filter((r) => r.artefact === a.artefact_id).map(toRecord),
    accessMode: a.access_mode,
    purposeCode: a.purpose,
    statusChangedAt: a.status_changed_at,
  };
}

const purposeText = (code: string) =>
  PURPOSES.find((p) => p.code === code)?.text ?? code;

export type HiuConsentRequest = Omit<AbdmConsentRequest, "artefacts"> & {
  /** care_abdm_be: the init is queued and the HIE-CM has not answered yet. */
  pending: boolean;
  /** The status exactly as care_abdm_be returned it (`pending` until `on-init`). */
  beStatus: BeConsentRequestStatus;
  patientName: string;
  abhaAddress: string;
  abhaNumber: string;
  artefacts: HiuArtefact[];
};

function toRequest(
  r: BeConsentRequest,
  records: BeHealthRecord[],
): HiuConsentRequest {
  const status: AbdmConsentRequestStatus =
    r.status === "pending" ? "REQUESTED" : r.status;
  const created = r.created_date ?? new Date().toISOString();
  return {
    id: r.id,
    consentRequestId: r.consent_request_id ?? "",
    status,
    pending: r.status === "pending",
    open: r.status === "pending" || r.status === "REQUESTED",
    purposeCode: r.purpose,
    purposeText: purposeText(r.purpose),
    hiTypes: r.hi_types,
    dateFrom: r.date_from ?? created,
    dateTo: r.date_to ?? created,
    dataEraseAt: r.data_erase_at ?? "",
    hipId: r.hip_id,
    hipName: r.hip_name,
    requestedBy: r.requester_name,
    requestedAt: created,
    statusCheckedAt: r.status_checked_at,
    decidedAt: r.decided_at,
    reason: r.reason,
    requestId: "",
    failure:
      r.status === "failed" || r.error_code
        ? failure(r.error_code, r.last_error)
        : null,
    artefacts: r.artefacts.map((a) => toArtefact(a, records)),
    beStatus: r.status,
    patientName: r.patient_name ?? "",
    abhaAddress: r.abha_address,
    abhaNumber: r.abha_number ?? "",
  };
}

export type HiuState = Omit<AbdmHiuState, "requests"> & {
  requests: HiuConsentRequest[];
};

/** The card's whole state for one patient. */
export async function loadHiuState(
  patientId: string,
  created?: string,
  list?: Results<BeConsentRequest>,
): Promise<HiuState> {
  const [requests, records, registration, abha] = await Promise.all([
    list ??
      beGet<Results<BeConsentRequest>>(`${HIU}/consent_requests/`, {
        patient: patientId,
      }),
    beGet<Results<BeHealthRecord>>(`${HIU}/records/`, {
      patient: patientId,
    }).catch(() => ({ results: [] as BeHealthRecord[] })),
    facilityRegistration(),
    patientAbha(patientId),
  ]);
  return {
    facilityConfigured: Boolean(registration?.hiu_id),
    // care_abdm_be serves the data-push URL itself; the bridge URL is checked by `abdm_readiness`.
    callbackUrlSet: true,
    patientAbhaAddress: abha?.abha_address ?? "",
    purposes: PURPOSES,
    hiTypes: HI_TYPES,
    defaults: defaults(),
    requests: requests.results.map((r) => toRequest(r, records.results)),
    created,
  };
}

// ---- routes ------------------------------------------------------------------------------------

export const hiuRoutes = apiRoutes({
  consentRequests: {
    path: `${HIU}/consent_requests/?patient={patientId}`,
    method: HttpMethod.GET,
    TResponse: {} as HiuState,
    prepare: (call) =>
      to(`${HIU}/consent_requests/`, {
        map: () => ({ patient: call.pathParams.patientId }),
      })(call),
    // The list alone is not the card's state: read the rest alongside it.
    transform: async (list: Results<BeConsentRequest>, call) =>
      loadHiuState(String(call.query.patient), undefined, list),
  },
  createConsentRequest: {
    path: `${HIU}/consent_requests/?patient={patientId}`,
    method: HttpMethod.POST,
    TRequest: {} as AbdmConsentRequestCreate,
    TResponse: {} as HiuState,
    prepare: (call) =>
      to(`${HIU}/consent_requests/`, {
        map: (b) => ({
          patient: call.pathParams.patientId,
          purpose: b.purpose_code,
          hi_types: b.hi_types,
          date_from: b.date_from,
          date_to: b.date_to,
          data_erase_at: b.data_erase_at,
          hip_id: b.hip_id ?? "",
          hip_name: b.hip_name ?? "",
        }),
        facilityFrom: "facility_id",
      })(call),
    transform: async (r: BeConsentRequest) =>
      loadHiuState(r.patient ?? "", r.id),
  },
  /** `consent/v3/request/status`; the answer updates the request when `on-status` arrives. */
  refreshConsentRequest: {
    path: `${HIU}/consent_requests/refresh/`,
    method: HttpMethod.POST,
    TRequest: {} as { consent_request: string },
    TResponse: {} as BeConsentRequest,
    prepare: to(`${HIU}/consent_requests/refresh/`),
  },
  /** Ask the artefact's HIP for its records again, optionally for a narrower window. */
  fetchArtefactRecords: {
    path: `${HIU}/artefacts/fetch_records/`,
    method: HttpMethod.POST,
    TRequest: {} as { artefact: string; date_from?: string; date_to?: string },
    TResponse: {} as BeHiRequest,
    prepare: to(`${HIU}/artefacts/fetch_records/`),
  },
  /** `consent/v3/fetch` again, to see where the artefact stands (a revoke shows as REVOKED). */
  refetchArtefact: {
    path: `${HIU}/artefacts/refetch/`,
    method: HttpMethod.POST,
    TRequest: {} as { artefact: string },
    TResponse: {} as BeArtefact,
    prepare: to(`${HIU}/artefacts/refetch/`),
  },
  /** The gateway's own view of a transfer (`health-information/request/status`). */
  transferStatus: {
    path: `${HIU}/artefacts/transfer_status/`,
    method: HttpMethod.GET,
    TResponse: {} as Record<string, unknown>,
    prepare: to(`${HIU}/artefacts/transfer_status/`),
  },
  fetchedRecord: {
    path: `${HIU}/records/{recordId}/`,
    method: HttpMethod.GET,
    TResponse: {} as AbdmFetchedRecordDetail,
    prepare: to(`${HIU}/records/{recordId}/`),
    transform: (r: BeHealthRecord): AbdmFetchedRecordDetail => ({
      ...toRecord(r),
      bundle: r.bundle,
    }),
  },
  providers: {
    path: `${HIU}/providers/`,
    method: HttpMethod.GET,
    TResponse: {} as { results: (AbdmProvider & { city?: string })[] },
    prepare: to(`${HIU}/providers/`),
    transform: (r: Results<BeProvider>) => ({
      results: r.results.map((p) => ({
        id: p.id,
        name: p.name,
        isHip: p.is_hip !== false,
        city: p.city ?? undefined,
      })),
    }),
  },
});
