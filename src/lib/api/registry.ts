/**
 * M4 (registry): `/api/care_abdm_be/registry/`.
 *
 * Facility side (HFR link, bridge services, onboarding, contact OTP) needs a facility: it comes
 * from the route's `facilityId` path param, else the URL / the last slot (lib/facility.ts).
 *
 * Professional side (the caller's own HPR ID) sends **no** facility: care_abdm_be then lets any
 * signed-in user act on their own account (`HprRef`), which is what the user profile page needs.
 *
 * The screens were written for a backend that answered one composite state per call
 * (`AbdmHprState`, `AbdmHfrState`). care_abdm_be answers one resource per call and threads
 * journeys with server-side sessions, so the composites are rebuilt here; the session objects a
 * journey hands out (HPR OTP login, HPID creation) are kept in sessionStorage until they finish.
 */
import { IDENTITY, REGISTRY, careGet, to } from "@/lib/api/be";
import type {
  AbdmDocumentSlot,
  AbdmFacilityConfig,
  AbdmFacilityConfigUpdate,
  AbdmFacilityFormOptions,
  AbdmFailureBlock,
  AbdmHfrFacility,
  AbdmHfrOnboarding,
  AbdmHfrSearchResult,
  AbdmHfrState,
  AbdmHfrStep,
  AbdmHpidFinishBody,
  AbdmHpidTransaction,
  AbdmHprPublicRecord,
  AbdmHprState,
  AbdmMasterRow,
  CareFacilityCreate,
  CareGovtOrganization,
  FacilityBridgeActionResponse,
} from "@/lib/careApi";
import { activeFacility, requireFacility } from "@/lib/facility";
import {
  HttpMethod,
  type PreparedCall,
  apiRoutes,
  request,
} from "@/lib/request";

// ---- care_abdm_be shapes -----------------------------------------------------------------------

/** `AbdmFacilitySpec` */
export type BeAbdmFacility = {
  id: string;
  hfr_id: string;
  hfr_name: string;
  hip_name: string;
  hip_id: string;
  hiu_id: string;
  hip_service_id: string;
  hiu_service_id: string;
  is_hip: boolean;
  is_hiu: boolean;
  status: "pending" | "registered" | "failed" | "inactive";
  hfr_verified_at: string | null;
  registered_at: string | null;
  contact_verified_at: string | null;
  last_error: string;
  hfr: Record<string, string>;
};

/** `HealthProfessionalSpec` */
export type BeProfessional = {
  id: string;
  user: string;
  hpr_id: string;
  hpr_address: string;
  name: string;
  category: string;
  verified: boolean;
  verified_at: string | null;
  source: "linked" | "login" | "created" | "";
  logged_in: boolean;
  session_expires_at: string | null;
  hpr_details: Record<string, unknown>;
};

/** `HfrOnboardingSpec` */
export type BeOnboarding = {
  id: string;
  status: AbdmHfrOnboarding["status"];
  tracking_id: string;
  hfr_id: string;
  hpr_id: string;
  last_message: string;
  last_error: string;
  submitted_at: string | null;
  next_step: AbdmHfrStep | null;
  dedup_results: Record<string, unknown>[];
  data: {
    basic?: Record<string, unknown>;
    additional?: Record<string, unknown>;
    detailed?: Record<string, unknown>;
    submit?: Record<string, unknown>;
  };
  created_date?: string;
};

/** `RegistrySession.public()`: a journey step, never the txnId. */
export type BeRegistrySession = {
  id: string;
  kind: "hpid" | "login" | "password" | "recover_id" | "contact";
  step: string;
  hpr_id: string;
  expires_at: string;
  url?: string;
  mobile_masked?: string;
  name?: string;
  gender?: string;
  year_of_birth?: string;
  suggestions?: string[];
  message?: string;
  birthdate?: string;
  address?: string;
  state?: string;
  district?: string;
  resend_count?: number;
  resend_available_at?: string;
  existing_account?: boolean;
  mobile_matched?: boolean;
};

/** `GET hfr/onboarding/prefill/`: the step bodies built from the CARE facility. */
export type BeOnboardingPrefill = {
  bodies: {
    dedup?: Record<string, unknown>;
    basic?: { facilityInformation?: Record<string, unknown> };
    additional?: Record<string, unknown>;
    detailed?: Record<string, unknown>;
    submit?: Record<string, unknown>;
  };
  matched?: Record<string, unknown>;
  missing?: string[];
  review?: string[];
  notes?: string[];
};

// ---- screen shapes beyond the upstream ones ----------------------------------------------------

/** The facility config plus what care_abdm_be adds: roles, HIU id, status, contact check. */
export type RegistryFacilityConfig = AbdmFacilityConfig & {
  hiu_id?: string;
  is_hip?: boolean;
  is_hiu?: boolean;
  status?: BeAbdmFacility["status"] | "";
  contact_verified_at?: string | null;
};

export type HfrState = Omit<AbdmHfrState, "config"> & {
  config: RegistryFacilityConfig;
};

type UpstreamProfile = NonNullable<AbdmHprState["profile"]>;
export type HprProfile = Omit<UpstreamProfile, "source"> & {
  /** `linked`: added by HPR ID alone, without logging in (care_abdm_be `professional/link/`). */
  source: "login" | "created" | "linked";
  /** True when the record was checked against HPR. */
  verified: boolean;
};
export type HprState = Omit<AbdmHprState, "profile"> & {
  profile: HprProfile | null;
  /** Set by the answer that found an HPR ID on the Aadhaar number instead of creating one. */
  foundExisting?: boolean;
};

export type HfrRadiusQuery = {
  centerLat: number;
  centerLon: number;
  radiusInKm: number;
  [k: string]: unknown;
};

// ---- calls -------------------------------------------------------------------------------------

type Data = Record<string, unknown>;
type Query = PreparedCall["query"];

/** One care_abdm_be call from inside a transform. `facility`: an id, or none for own-account calls. */
async function be<T>(
  method: HttpMethod,
  path: string,
  data: Data = {},
  facility?: string,
): Promise<T> {
  const payload = facility ? { ...data, facility } : data;
  return request(
    { path, method, TResponse: {} as T },
    method === HttpMethod.GET
      ? { queryParams: payload as Query }
      : { body: payload },
  );
}

/**
 * A `prepare` for the caller's own HPR account: no facility, ever (the profile page has none,
 * and with one the facility's desk permission would apply instead).
 */
function own(
  path: string,
  opts: {
    method?: HttpMethod;
    map?: (body: Data, call: PreparedCall) => Data;
  } = {},
) {
  return (call: PreparedCall): PreparedCall => {
    const method = opts.method ?? call.method;
    const src = (call.body ?? {}) as Data;
    const mapped = opts.map ? opts.map(src, call) : src;
    return method === HttpMethod.GET
      ? {
          ...call,
          path,
          method,
          pathParams: {},
          query: { ...call.query, ...(mapped as Query) },
          body: undefined,
        }
      : { ...call, path, method, pathParams: {}, body: mapped };
  };
}

// ---- client-held journey sessions --------------------------------------------------------------

const LOGIN_KEY = "care_abdm_fe:hpr_login";
const HPID_KEY = "care_abdm_fe:hpid";
const REGISTERED_KEY = "care_abdm_fe:hpr_registered:";
const COUNTERS_KEY = "care_abdm_fe:counters:";

function load<T>(key: string, storage: "session" | "local" = "session"): T | null {
  try {
    const raw = (storage === "local" ? localStorage : sessionStorage).getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function save(key: string, value: unknown, storage: "session" | "local" = "session") {
  try {
    const s = storage === "local" ? localStorage : sessionStorage;
    if (value === null || value === undefined) s.removeItem(key);
    else s.setItem(key, JSON.stringify(value));
  } catch {
    /* storage disabled: the journey restarts on reload */
  }
}
const live = <S extends { expires_at: string }>(s: S | null | undefined) =>
  s && new Date(s.expires_at).getTime() > Date.now() ? s : null;

type HpidHeld = { session: BeRegistrySession; otpSentAt: string | null };

/** Scan and Share counter codes. care_abdm_be keeps no list (its queue is CARE's tokens). */
export function loadCounters(facilityId: string): string[] {
  return load<string[]>(COUNTERS_KEY + facilityId, "local") ?? [];
}
export function saveCounters(facilityId: string, counters: string[]) {
  save(COUNTERS_KEY + facilityId, counters, "local");
}

/** Forget an OTP login in progress (the server session expires by itself). */
export function forgetPendingLogin() {
  save(LOGIN_KEY, null);
}

// ---- mapping -----------------------------------------------------------------------------------

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export function formatHprNumber(value: string) {
  const d = (value ?? "").replace(/\D/g, "");
  return d.length === 14
    ? `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6, 10)}-${d.slice(10)}`
    : value;
}

export function toHfrFacility(r: Data): AbdmHfrFacility {
  return {
    facilityId: str(r.facilityId),
    facilityName: str(r.facilityName),
    facilityStatus: str(r.facilityStatus),
    facilityType: str(r.facilityType),
    facilityTypeCode: str(r.facilityTypeCode),
    ownership: str(r.ownership),
    ownershipCode: str(r.ownershipCode),
    systemOfMedicine: str(r.systemOfMedicine),
    address: str(r.address),
    pincode: str(r.pincode),
    stateName: str(r.stateName),
    stateLGDCode: str(r.stateLGDCode),
    districtName: str(r.districtName),
    districtLGDCode: str(r.districtLGDCode),
    subDistrictName: str(r.subDistrictName),
    latitude: str(r.latitude),
    longitude: str(r.longitude),
    systemOfMedicineCode: str(r.systemOfMedicineCode) || undefined,
    subDistrictLGDCode: str(r.subDistrictLGDCode) || undefined,
    villageCityTownName: str(r.villageCityTownName) || undefined,
    villageCityTownLGDCode: str(r.villageCityTownLGDCode) || undefined,
  };
}

const blankConfig = (facilityId?: string): RegistryFacilityConfig => ({
  facility_id: "",
  facility_name: "",
  hip_name: "",
  counters: facilityId ? loadCounters(facilityId) : [],
  status: "",
});

export function toConfig(
  r: BeAbdmFacility | null | undefined,
  facilityId?: string,
): RegistryFacilityConfig {
  if (!r) return blankConfig(facilityId);
  return {
    hip_id: r.hip_id,
    hiu_id: r.hiu_id,
    facility_id: r.hfr_id,
    facility_name: r.hfr_name,
    hip_name: r.hip_name,
    counters: facilityId ? loadCounters(facilityId) : [],
    hfr: {
      ...toHfrFacility({
        ...(r.hfr ?? {}),
        facilityId: r.hfr_id,
        facilityName: r.hfr_name,
      }),
      linked_at: r.hfr_verified_at ?? undefined,
    },
    hrp_registered_at: r.registered_at ?? undefined,
    last_error: r.last_error,
    is_hip: r.is_hip,
    is_hiu: r.is_hiu,
    status: r.status,
    contact_verified_at: r.contact_verified_at,
  };
}

function failureFrom(message: string): AbdmFailureBlock {
  if (!message) return null as unknown as AbdmFailureBlock;
  return {
    code: "",
    action: "",
    retry: "now",
    retryAt: null,
    what: message,
    nextStep: "",
    detail: message,
    details: [message],
    supportReference: "",
  } as unknown as AbdmFailureBlock;
}

/** HFR's basic step body is `{facilityInformation: {...}}`; the wizard edits the inner block. */
const unwrapBasic = (b: Data | undefined) =>
  ((b?.facilityInformation as Data | undefined) ?? b ?? {}) as Data;

export function toOnboarding(
  o: BeOnboarding | null | undefined,
): AbdmHfrOnboarding | null {
  if (!o) return null;
  return {
    status: o.status,
    nextStep: (o.next_step ?? "submit") as AbdmHfrStep,
    trackingId: o.tracking_id,
    facilityId: o.hfr_id,
    dedupResults: o.dedup_results ?? [],
    basic: unwrapBasic(o.data?.basic),
    additional: o.data?.additional ?? {},
    detailed: o.data?.detailed ?? {},
    submit: o.data?.submit ?? {},
    lastMessage: o.last_message,
    submittedAt: o.submitted_at,
    createdAt: o.created_date ?? "",
    startedBy: "",
    hprId: o.hpr_id,
    failure: failureFrom(o.last_error),
  };
}

const roleOf = (d: Data) => {
  const role = Number(d.role ?? d.roleId);
  return Number.isFinite(role) && role > 0 ? role : null;
};

function gateSession(p: BeProfessional | null): HfrState["hprSession"] {
  return {
    hprId: p ? p.hpr_address || formatHprNumber(p.hpr_id) : "",
    name: p?.name ?? "",
    active: Boolean(p?.logged_in),
    expiresAt: p?.session_expires_at ?? null,
    role: roleOf(p?.hpr_details ?? {}),
  };
}

async function ownProfessional(): Promise<BeProfessional | null> {
  const r = await be<{ results: BeProfessional[] }>(
    HttpMethod.GET,
    `${REGISTRY}/professional/`,
  );
  return r.results?.[0] ?? null;
}

/** The setup card's and the onboarding wizard's state, from 3 care_abdm_be reads. */
async function hfrState(
  facilityId: string,
  registration?: BeAbdmFacility | null,
): Promise<HfrState> {
  const [reg, onboarding, professional] = await Promise.all([
    registration !== undefined
      ? Promise.resolve(registration)
      : be<{ results: BeAbdmFacility[] }>(
          HttpMethod.GET,
          `${REGISTRY}/facility/`,
          {},
          facilityId,
        ).then((r) => r.results?.[0] ?? null),
    be<{ results: BeOnboarding[] }>(
      HttpMethod.GET,
      `${REGISTRY}/hfr/onboarding/`,
      {},
      facilityId,
    )
      .then((r) => r.results?.[0] ?? null)
      .catch(() => null),
    ownProfessional().catch(() => null),
  ]);
  const config = toConfig(reg, facilityId);
  const hfr = config.hfr ?? {};
  return {
    config,
    onboarding: toOnboarding(onboarding),
    hprSession: gateSession(professional),
    prefill: {
      facilityName: str(hfr.facilityName),
      address: str(hfr.address),
      pincode: str(hfr.pincode),
      phone: "",
      latitude: str(hfr.latitude),
      longitude: str(hfr.longitude),
    },
  };
}

export const HPR_ROLES = [
  { code: 1, name: "Healthcare Professional" },
  { code: 2, name: "Facility Manager" },
  { code: 3, name: "Healthcare Professional and Facility Manager" },
];

const HPID_STATUS: Record<string, AbdmHpidTransaction["status"]> = {
  link_sent: "link_created",
  aadhaar_verified: "aadhaar_verified",
  mobile_otp_sent: "aadhaar_verified",
  mobile_verified: "mobile_verified",
  completed: "created",
};

function toTransaction(held: HpidHeld | null): AbdmHpidTransaction | null {
  if (!held) return null;
  const s = held.session;
  const details: Record<string, string> = {};
  if (s.name) details.name = s.name;
  if (s.gender) details.gender = s.gender;
  if (s.birthdate || s.year_of_birth)
    details.birthdate = s.birthdate || s.year_of_birth || "";
  if (s.address) details.address = s.address;
  if (s.district) details.district = s.district;
  if (s.state) details.state = s.state;
  if (s.mobile_masked) details.mobile = s.mobile_masked;
  return {
    id: s.id,
    status: s.existing_account
      ? "account_exists"
      : (HPID_STATUS[s.step] ?? "failed"),
    aadhaarUrl: s.url ?? "",
    linkExpiresAt: s.expires_at,
    details,
    mobileMasked: s.mobile_masked ?? "",
    mobileVerified: s.step === "mobile_verified",
    otpSentAt: held.otpSentAt,
    resendCount: s.resend_count ?? 0,
    resendAvailableAt: s.resend_available_at ?? null,
    suggestions: s.suggestions ?? [],
    hprId: s.hpr_id,
    hprIdNumber: "",
    failure: null as unknown as AbdmFailureBlock,
  };
}

type CareUser = { username?: string; first_name?: string; last_name?: string };

/**
 * The profile section's state: the saved professional record plus the journeys in progress.
 * `given`: the professional already read (null: none linked), else it is read here.
 */
/** The HPR profile the screens read, from the BE professional row. */
function profileOf(
  professional: BeProfessional | null,
  registeredAt: string | null = null,
): HprProfile | null {
  const d = professional?.hpr_details ?? {};
  return professional
      ? {
          hprId: professional.hpr_address || str(d.hprId),
          hprIdNumber: formatHprNumber(professional.hpr_id),
          name: professional.name,
          categoryCode: str(d.categoryId ?? d.hpCategoryCode ?? ""),
          subCategoryCode: str(d.subCategoryId ?? d.hpSubCategoryCode ?? ""),
          role: roleOf(d),
          source: professional.source || "linked",
          account: d,
          registeredAt,
          verifiedAt: professional.verified_at,
          professional: { info: d },
          verified: professional.verified,
        }
      : null;
}

export async function hprState(given?: BeProfessional | null): Promise<HprState> {
  const [professional, me] = await Promise.all([
    given === undefined ? ownProfessional() : Promise.resolve(given),
    careGet<CareUser>("/api/v1/users/getcurrentuser/").catch(
      () => null as CareUser | null,
    ),
  ]);
  const pending = live(load<BeRegistrySession>(LOGIN_KEY));
  let hpid = load<HpidHeld>(HPID_KEY);
  if (
    hpid &&
    (!live(hpid.session) || (professional && hpid.session.step === "completed"))
  ) {
    save(HPID_KEY, null);
    hpid = null;
  }
  const registeredAt = professional
    ? load<string>(REGISTERED_KEY + professional.hpr_id, "local")
    : null;
  return {
    profile: profileOf(professional ?? null, registeredAt),
    session: {
      active: Boolean(professional?.logged_in),
      expiresAt: professional?.session_expires_at ?? null,
      method: "",
    },
    pendingLogin: pending
      ? {
          id: pending.id,
          hprId: pending.hpr_id,
          mobileMasked: pending.mobile_masked ?? "",
          attempts: 0,
        }
      : null,
    transaction: toTransaction(hpid),
    loginMethods: ["password", "aadhaar_otp", "mobile_otp"],
    roles: HPR_ROLES,
    careUser: {
      username: me?.username ?? "",
      name: [me?.first_name, me?.last_name].filter(Boolean).join(" "),
      councilRegistration: "",
    },
  };
}


// ---- another member's HPR ID (facility admins) ---------------------------------------------------

export type FacilityProfessionalStatus = "active" | "expired" | "linked" | "not_linked";

/** `GET registry/professional/members/`: one row per member of the facility. */
export type FacilityProfessional = {
  user: { id: string; username: string; name: string; user_type: string };
  status: FacilityProfessionalStatus;
  professional: BeProfessional | null;
};

/** The member's HPID journey is held apart from the caller's own (one per member). */
const memberHpidKey = (userId: string) => `${HPID_KEY}:${userId}`;

/** The HPID wizard's state for a member's journey: the held session and, once created, the profile. */
export async function memberHpidState(
  userId: string,
  professional: BeProfessional | null = null,
): Promise<HprState> {
  let held = load<HpidHeld>(memberHpidKey(userId));
  if (held && (!live(held.session) || professional)) {
    save(memberHpidKey(userId), null);
    held = null;
  }
  return {
    profile: profileOf(professional),
    session: { active: false, expiresAt: null, method: "" },
    pendingLogin: null,
    transaction: toTransaction(held),
    loginMethods: ["password", "aadhaar_otp", "mobile_otp"],
    roles: HPR_ROLES,
    careUser: { username: "", name: "", councilRegistration: "" },
  };
}

/** The BE call for one step of a member's HPID journey (see `hpidCreateForMember`). */
function prepareMemberHpid(call: PreparedCall, userId: string): PreparedCall {
  const session = load<HpidHeld>(memberHpidKey(userId))?.session.id;
  switch (call.pathParams.action) {
    case "start":
      return to(`${HPID}/generate_link/`, { map: (b) => ({ user: userId, consent: b.consent }) })(call);
    case "poll":
      return to(`${HPID}/status/`, { method: HttpMethod.GET, map: () => ({ session }) })(call);
    case "mobile":
      return to(`${HPID}/mobile/`, { map: (b) => ({ session, mobile: b.mobile }) })(call);
    case "mobile-verify":
      return to(`${HPID}/verify_mobile_otp/`, { map: (b) => ({ session, otp: b.otp }) })(call);
    case "suggestions":
      return to(`${HPID}/suggestions/`, { method: HttpMethod.GET, map: () => ({ session }) })(call);
    case "finish":
      return to(`${HPID}/create_hpr_id/`, { map: (b) => ({ ...b, session }) })(call);
    default:
      // cancel: drop the held journey and read the member back.
      save(memberHpidKey(userId), null);
      return to(PROFESSIONAL, { method: HttpMethod.GET, map: () => ({ user: userId }) })(call);
  }
}

/** A journey answer is a session (it has `kind` and `step`). */
const isSession = (x: unknown): x is BeRegistrySession =>
  Boolean(x && typeof x === "object" && "kind" in x && "step" in x);

// ---- masters -----------------------------------------------------------------------------------

type MasterTarget = {
  path: string;
  kind?: string;
  params: (p: Record<string, string>) => Record<string, string>;
  /** HFR lists need a facility; HPR ones do not. */
  facility: boolean;
};

const HFR_M = `${REGISTRY}/hfr/masters/`;
const HPR_M = `${REGISTRY}/hpr/masters/`;
const pick =
  (map: Record<string, string>) =>
  (p: Record<string, string>): Record<string, string> =>
    Object.fromEntries(
      Object.entries(map)
        .map(([key, from]) => [key, p[from] ?? ""])
        .filter(([, v]) => v),
    );
const none = () => ({});
const hfr = (kind: string, params: MasterTarget["params"] = none): MasterTarget => ({
  path: HFR_M,
  kind,
  params,
  facility: true,
});
const hpr = (kind: string, params: MasterTarget["params"] = none): MasterTarget => ({
  path: HPR_M,
  kind,
  params,
  facility: false,
});

/** The screens' master kinds (upstream names) → care_abdm_be's `kind` and parameter names. */
const MASTERS: Record<string, MasterTarget> = {
  "lgd-states": hfr("hfr-states"),
  "lgd-districts": hfr("hfr-districts", pick({ stateCode: "state" })),
  "lgd-subdistricts": hfr("hfr-subdistricts", pick({ districtCode: "district" })),
  "facility-master-types": hfr("hfr-master-types"),
  "facility-master": hfr("hfr-master-data", pick({ type: "type" })),
  "facility-types": hfr(
    "hfr-facility-types",
    pick({ ownershipCode: "ownership", systemOfMedicineCode: "som" }),
  ),
  "facility-subtypes": hfr("hfr-facility-subtypes", pick({ facilityTypeCode: "type" })),
  "owner-subtypes": hfr(
    "hfr-owner-subtypes",
    pick({ ownershipCode: "ownership", ownerSubtypeCode: "subtype" }),
  ),
  specialities: hfr("hfr-specialities", pick({ systemOfMedicineCode: "som" })),
  psu: hfr("hfr-psu", pick({ ministry: "ministry" })),
  "hpr-categories": {
    path: `${REGISTRY}/hpid/categories/`,
    params: (p) => ({ role: p.role || "1" }),
    facility: false,
  },
  "hpr-subcategories": {
    path: `${REGISTRY}/hpid/categories/sub/`,
    params: (p) => ({ categoryCode: p.category ?? "", role: p.role || "1" }),
    facility: false,
  },
  "hpr-states": hpr("hpr-states"),
  "hpr-specialities": hpr("hpr-specialities", pick({ systemOfMedicineCode: "som" })),
  "hpr-districts": hpr("hpr-districts-by-state", pick({ id: "state" })),
  "hpr-subdistricts": hpr("hpr-subdistricts-by-district", pick({ id: "district" })),
  countries: hpr("hpr-countries"),
  languages: hpr("hpr-languages"),
  "system-of-medicines": hpr("hpr-systems-of-medicine"),
  "medical-councils": hpr("hpr-medical-councils"),
  "nurse-councils": hpr("hpr-nurse-councils"),
  courses: hpr("hpr-courses", (p) => ({
    systemOfMedicine: p.system ?? "",
    hprType: p.hpr_type || "doctor",
    qualificationCount: p.count || "0",
  })),
  "colleges-by-state": hpr("hpr-colleges-by-state", pick({ id: "state" })),
  universities: hpr("hpr-universities-by-college", pick({ id: "college" })),
};

/** The registry publishes no list for the owner sub-type codes it accepts. */
const OWNER_SUBTYPES: Record<string, string[]> = {
  G: ["C"],
  P: ["P", "NP"],
  PP: ["P", "NP"],
};
const OWNER_SUBTYPE_NAMES: Record<string, string> = {
  C: "Central Government",
  P: "For profit",
  NP: "Not for profit",
};
export function ownerSubtypeCodes(ownership: string): AbdmMasterRow[] {
  return (OWNER_SUBTYPES[(ownership ?? "").trim()] ?? []).map((code) => ({
    code,
    name: OWNER_SUBTYPE_NAMES[code],
  }));
}

const CODE_KEYS = ["id", "code", "lgdCode", "stateCode", "districtCode", "type"];
const NAME_KEYS = [
  "value",
  "name",
  "desc",
  "stateName",
  "districtName",
  "subDistrictName",
  "enShortName",
  "medicalSystem",
];
const present = (it: Data) => (k: string) =>
  it[k] !== undefined && it[k] !== null && it[k] !== "";

/**
 * Every master shape → `[{code, name, children?}]`. The register bodies take the master `id`,
 * so `id` wins over a slug `code`. Values are trimmed (the sandbox pads some).
 */
export function masterRows(payload: unknown): AbdmMasterRow[] {
  let rows: unknown = payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const p = payload as Data;
    rows = Array.isArray(p.data)
      ? p.data
      : Array.isArray(p.results)
        ? p.results
        : Object.values(p).find(Array.isArray);
  }
  if (!Array.isArray(rows)) return [];
  const out: AbdmMasterRow[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const it = item as Data;
    const codeKey = CODE_KEYS.find(present(it));
    const nameKey = NAME_KEYS.find(present(it));
    if (!codeKey || !nameKey) continue;
    const row: AbdmMasterRow = {
      code: String(it[codeKey]).trim(),
      name: String(it[nameKey]).trim(),
    };
    if (present(it)("isoCode")) row.lgd = String(it.isoCode).trim();
    const kids = it.subCategories ?? it.districts ?? it.subDistricts;
    if (Array.isArray(kids)) row.children = masterRows(kids);
    out.push(row);
  }
  return out;
}

// ---- documents ---------------------------------------------------------------------------------

/** `fetch-documents-list` → the slots the upload call needs, without the bytes. */
function documentSlots(answer: unknown): { slots: AbdmDocumentSlot[] } {
  const data = (answer && typeof answer === "object" ? answer : {}) as Data;
  const root =
    data.documentList && typeof data.documentList === "object"
      ? data.documentList
      : data;
  const slots: AbdmDocumentSlot[] = [];
  const walk = (node: unknown, group: string) => {
    if (Array.isArray(node)) {
      node.forEach((n) => walk(n, group));
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Data)) {
      if (
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        "id" in (value as Data)
      ) {
        const v = value as Data;
        slots.push({
          group,
          type: key,
          id: Number(v.id),
          hasData: Boolean(v.data),
          system: str(v.systemOfMedicide ?? v.systemOfMedicine),
        });
      } else {
        walk(value, key);
      }
    }
  };
  walk(root, "");
  return { slots };
}

// ---- "Add a facility" helpers ------------------------------------------------------------------

/** CARE's own facility types and features (care/emr/resources/facility/spec.py), as the host form has them. */
export const CARE_FACILITY_FORM_OPTIONS: AbdmFacilityFormOptions = {
  facilityTypes: (
    [
      [1, "Educational Inst"],
      [2, "Private Hospital"],
      [3, "Other"],
      [4, "Hostel"],
      [5, "Hotel"],
      [6, "Lodge"],
      [7, "TeleMedicine"],
      [9, "Govt Labs"],
      [10, "Private Labs"],
      [800, "Primary Health Centres"],
      [802, "Family Health Centres"],
      [803, "Community Health Centres"],
      [830, "Taluk Hospitals"],
      [840, "Women and Child Health Centres"],
      [860, "District Hospitals"],
      [870, "Govt Medical College Hospitals"],
      [900, "Co-operative hospitals"],
      [910, "Autonomous healthcare facility"],
      [1010, "COVID-19 Domiciliary Care Center"],
      [1100, "First Line Treatment Centre"],
      [1200, "Second Line Treatment Center"],
      [1300, "Shifting Centre"],
      [1400, "Covid Management Center"],
      [1500, "Request Approving Center"],
      [1510, "Request Fulfilment Center"],
      [1600, "District War Room"],
      [3000, "Clinical Non Governmental Organization"],
      [3001, "Non Clinical Non Governmental Organization"],
      [4000, "Community Based Organization"],
    ] as const
  ).map(([id, name]) => ({ id, name })),
  features: (
    [
      [1, "CT Scan Facility"],
      [2, "Maternity Care"],
      [3, "X-Ray Facility"],
      [4, "Neonatal Care"],
      [5, "Operation Theater"],
      [6, "Blood Bank"],
    ] as const
  ).map(([id, name]) => ({ id, name })),
};

const nameKey = (s: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function govtByName(
  name: string,
  parent?: string,
): Promise<CareGovtOrganization | null> {
  if (!name?.trim()) return null;
  try {
    const r = await request(
      {
        path: "/api/v1/govt/organization/",
        method: HttpMethod.GET,
        TResponse: {} as { results: CareGovtOrganization[] },
      },
      { queryParams: { parent: parent ?? "", limit: 200, name } },
    );
    return r.results.find((o) => nameKey(o.name) === nameKey(name)) ?? null;
  } catch {
    return null;
  }
}

/** A registry record as the CARE facility form's prefill (care-abdm computed this server-side). */
export type FacilityPrefill = {
  registry: AbdmHfrFacility;
  care: {
    name: string;
    address: string;
    pincode: number | null;
    latitude: number | null;
    longitude: number | null;
    facility_type: string;
    state_name: string;
    district_name: string;
  };
  geo: {
    state: CareGovtOrganization | null;
    district: CareGovtOrganization | null;
  };
  hipName: string;
  /** care_abdm_be cannot tell which CARE facility an HFR id is linked to; always null. */
  alreadyLinked: { id: string; name: string } | null;
};

const num = (v: string) => (v && Number.isFinite(Number(v)) ? Number(v) : null);

export function defaultHipName(name: string) {
  return (
    name
      .replace(/[^A-Za-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 30)
      .trim() || "CARE"
  );
}

export async function prefillFromRecord(
  record: AbdmHfrFacility,
): Promise<FacilityPrefill> {
  const state = await govtByName(record.stateName);
  const district = state ? await govtByName(record.districtName, state.id) : null;
  const pin = record.pincode.replace(/\D/g, "");
  return {
    registry: record,
    care: {
      name: record.facilityName,
      address: [record.address, record.subDistrictName].filter(Boolean).join(", "),
      pincode: pin.length === 6 ? Number(pin) : null,
      latitude: num(record.latitude),
      longitude: num(record.longitude),
      facility_type: "",
      state_name: record.stateName,
      district_name: record.districtName,
    },
    geo: { state, district },
    hipName: defaultHipName(record.facilityName),
    alreadyLinked: null,
  };
}

export type CreateFacilityRequest = {
  care: CareFacilityCreate;
  registry_id?: string;
  hip_name?: string;
  organization?: string;
};
export type CreateFacilityResponse = {
  facility: { id: string; name: string } & Data;
  abdm: RegistryFacilityConfig;
  registry: AbdmHfrFacility | null;
  /** The CARE facility exists but the registry link was refused; link again from the setup page. */
  link_error?: string;
};

/** Link a just-created facility, keeping a refusal as a message (the facility stays created). */
async function linkCreatedFacility(
  facilityId: string,
  registryId: string,
  hipName?: string,
): Promise<{ config: RegistryFacilityConfig; error?: string }> {
  try {
    const r = await be<BeAbdmFacility>(
      HttpMethod.POST,
      `${REGISTRY}/facility/link/`,
      { hfr_id: registryId, hip_name: hipName || undefined },
      facilityId,
    );
    return { config: toConfig(r, facilityId) };
  } catch (e) {
    const cause = (e as { cause?: Data }).cause;
    return {
      config: blankConfig(facilityId),
      error:
        str(cause?.errors ?? cause?.message) || "The registry link was refused.",
    };
  }
}

const searchResult = (r: {
  results?: Data[];
  total?: number | null;
  pages?: number | null;
}): AbdmHfrSearchResult => ({
  facilities: (r.results ?? []).map(toHfrFacility),
  message: "",
  total: r.total ?? r.results?.length ?? 0,
  pages: r.pages ?? 1,
});

const facilityOf = (call: PreparedCall) =>
  String((call.body as Data | undefined)?.facility ?? call.query.facility ?? "");

async function markRegistered(): Promise<HprState> {
  const professional = await ownProfessional();
  if (professional)
    save(REGISTERED_KEY + professional.hpr_id, new Date().toISOString(), "local");
  return hprState(professional);
}

/** The HPR ID card (`GET hpr/profile/card/`, a PNG), fetched with the CARE token. */
export const HPR_CARD_PATH = `${REGISTRY}/hpr/profile/card/`;

// ---- routes ------------------------------------------------------------------------------------

const PROFESSIONAL = `${REGISTRY}/professional/`;
const HPID = `${REGISTRY}/hpid/aadhaar`;

/** CARE's create answer, carried with the screen's request through to the transform. */
type CreateCall = PreparedCall & { original?: CreateFacilityRequest };

export const registryRoutes = apiRoutes({
  /** Host route: the setup page reads the facility name from CARE for its header. */
  hostFacility: {
    path: "/api/v1/facility/{facilityId}/",
    method: HttpMethod.GET,
    TResponse: {} as { id: string; name?: string },
  },

  // --- the facility's registration (HFR link + bridge services) ---
  facilityAbdm: {
    path: "/registry/facility/{facilityId}",
    method: HttpMethod.GET,
    TResponse: {} as RegistryFacilityConfig,
    prepare: to(`${REGISTRY}/facility/`),
    transform: (r: { results: BeAbdmFacility[] }, call) =>
      toConfig(r.results?.[0], facilityOf(call)),
  },
  /**
   * Counters stay in this browser (care_abdm_be has no store for them); the HIP name goes to
   * `hrp/add_update/`, which needs a linked facility: the setup page sends it only then.
   */
  updateFacilityAbdm: {
    path: "/registry/hrp/add_update/{facilityId}",
    method: HttpMethod.POST,
    TRequest: {} as AbdmFacilityConfigUpdate,
    TResponse: {} as RegistryFacilityConfig,
    prepare: (call) => {
      const b = call.body as AbdmFacilityConfigUpdate;
      saveCounters(requireFacility(call.pathParams.facilityId), b.counters ?? []);
      return to(`${REGISTRY}/hrp/add_update/`, {
        map: () => ({ hip_name: b.hip_name || undefined }),
      })(call);
    },
    transform: (r: BeAbdmFacility, call) => toConfig(r, facilityOf(call)),
  },
  /** Register (again) under the bridge; optionally a new HIP name or roles. */
  registerHrpService: {
    path: "/registry/hrp/add_update/{facilityId}",
    method: HttpMethod.POST,
    TRequest: {} as { hip_name?: string; is_hip?: boolean; is_hiu?: boolean },
    TResponse: {} as Omit<FacilityBridgeActionResponse, "config"> & {
      config: RegistryFacilityConfig;
    },
    prepare: to(`${REGISTRY}/hrp/add_update/`),
    transform: (r: BeAbdmFacility, call) => ({
      config: toConfig(r, facilityOf(call)),
      gateway: { status_code: 200, request_id: "", response: {} },
    }),
  },
  /** Re-read the service ids from the gateway (adopts a registration made elsewhere). */
  facilitySync: {
    path: "/registry/facility/sync/{facilityId}",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as RegistryFacilityConfig,
    prepare: to(`${REGISTRY}/facility/sync/`),
    transform: (r: BeAbdmFacility, call) => toConfig(r, facilityOf(call)),
  },
  /** Turn both services off at the gateway; the HFR link is kept. */
  facilityDeactivate: {
    path: "/registry/facility/deactivate/{facilityId}",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as RegistryFacilityConfig,
    prepare: to(`${REGISTRY}/facility/deactivate/`),
    transform: (r: BeAbdmFacility, call) => toConfig(r, facilityOf(call)),
  },
  /** The counter QR (`identity/abha/counter_qr/`): the PHR app URL with the HIP id and counter. */
  counterQr: {
    path: "/identity/abha/counter_qr/{facilityId}",
    method: HttpMethod.GET,
    TResponse: {} as { hip_id: string; counter: string; url: string },
    prepare: to(`${IDENTITY}/abha/counter_qr/`),
  },

  // --- HFR search and link ---
  hfrLookup: {
    path: "/registry/hfr/search/{facilityId}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHfrFacility,
    prepare: to(`${REGISTRY}/hfr/search/`, {
      map: (_, call) => ({ hfr_id: call.query.facility_id, facility_id: undefined }),
    }),
    transform: (r: { results?: Data[] }) => {
      if (!r.results?.length) throw new Error("HFR has no facility with this ID.");
      return toHfrFacility(r.results[0]);
    },
  },
  hfrSearch: {
    path: "/registry/hfr/search/{facilityId}",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHfrSearchResult,
    prepare: to(`${REGISTRY}/hfr/search/`),
    transform: searchResult,
  },
  /** `searchWithinRadiusWithFilter`: ABDM's body as given (centerLat, centerLon, radiusInKm, ...). */
  hfrRadiusSearch: {
    path: "/registry/hfr/search/radius/{facilityId}",
    method: HttpMethod.POST,
    TRequest: {} as HfrRadiusQuery,
    TResponse: {} as AbdmHfrSearchResult,
    prepare: to(`${REGISTRY}/hfr/search/radius/`, { map: (b) => ({ data: b }) }),
    transform: (r: unknown): AbdmHfrSearchResult => {
      const body = (r && typeof r === "object" && !Array.isArray(r) ? r : {}) as Data;
      const list = (
        Array.isArray(r)
          ? r
          : (body.facilities ??
            body.data ??
            Object.values(body).find(Array.isArray) ??
            [])
      ) as Data[];
      return {
        facilities: list.map(toHfrFacility),
        message: str(body.message),
        total: Number(body.totalFacilities ?? list.length),
        pages: Number(body.numberOfPages ?? 1),
      };
    },
  },
  /** Links the HFR id and registers the services under our bridge, in one call. */
  hfrLink: {
    path: "/registry/facility/link/{facilityId}",
    method: HttpMethod.POST,
    TRequest: {} as {
      facility_id: string;
      hip_name?: string;
      is_hip?: boolean;
      is_hiu?: boolean;
    },
    TResponse: {} as { config: RegistryFacilityConfig; registry: AbdmHfrFacility },
    prepare: to(`${REGISTRY}/facility/link/`, {
      map: ({ facility_id, ...rest }) => ({ hfr_id: facility_id, ...rest }),
    }),
    transform: (r: BeAbdmFacility, call) => {
      const config = toConfig(r, facilityOf(call));
      return { config, registry: config.hfr as AbdmHfrFacility };
    },
  },

  // --- HFR onboarding ---
  hfrOnboarding: {
    path: "/registry/hfr/onboarding/{facilityId}",
    method: HttpMethod.GET,
    TResponse: {} as HfrState,
    prepare: to(`${REGISTRY}/facility/`),
    transform: (r: { results: BeAbdmFacility[] }, call) =>
      hfrState(facilityOf(call), r.results?.[0] ?? null),
  },
  /** The step bodies care_abdm_be builds from the CARE facility, for review (nothing is sent). */
  hfrPrefillBodies: {
    path: "/registry/hfr/onboarding/prefill/{facilityId}",
    method: HttpMethod.GET,
    TResponse: {} as BeOnboardingPrefill,
    prepare: to(`${REGISTRY}/hfr/onboarding/prefill/`),
  },
  hfrOnboardingStep: {
    path: "/registry/hfr/onboarding/step/{facilityId}",
    method: HttpMethod.POST,
    TRequest: {} as { step: AbdmHfrStep; payload: Record<string, unknown> },
    TResponse: {} as HfrState,
    prepare: (call) => {
      const { step, payload } = call.body as { step: AbdmHfrStep; payload: Data };
      return to(`${REGISTRY}/hfr/onboarding/${step}/`, {
        map: () => ({
          data: step === "basic" ? { facilityInformation: payload } : payload,
        }),
      })(call);
    },
    transform: (_: unknown, call) => hfrState(facilityOf(call)),
  },
  /**
   * The OTP to the HFR record's registered contact (`hfr/hpr_linkage/`). care_abdm_be fills the
   * `source` itself (its settings); `transaction_id` carries its session id.
   */
  hfrOtp: {
    path: "/registry/hfr/hpr_linkage/{facilityId}",
    method: HttpMethod.POST,
    TRequest: {} as {
      action: "send" | "validate";
      facility_id?: string;
      transaction_id?: string;
      otp?: string;
    },
    TResponse: {} as {
      transactionId?: string;
      message: string;
      status: string;
      config?: RegistryFacilityConfig;
    },
    prepare: (call) => {
      const b = call.body as { action: string; transaction_id?: string; otp?: string };
      return b.action === "send"
        ? to(`${REGISTRY}/hfr/hpr_linkage/send_otp/`, { map: () => ({}) })(call)
        : to(`${REGISTRY}/hfr/hpr_linkage/validate_otp/`, {
            map: () => ({ session: b.transaction_id, otp: b.otp }),
          })(call);
    },
    transform: (r: BeRegistrySession | BeAbdmFacility, call) =>
      isSession(r)
        ? {
            transactionId: r.id,
            message: r.message ?? "",
            status: "sent",
          }
        : {
            message: "",
            status: "verified",
            config: toConfig(r as BeAbdmFacility, facilityOf(call)),
          },
  },

  // --- "Add a facility" ---
  facilityFormOptions: {
    path: "/care/facility-form-options",
    method: HttpMethod.GET,
    TResponse: {} as AbdmFacilityFormOptions,
    offline: () => CARE_FACILITY_FORM_OPTIONS,
  },
  /**
   * CARE's own create (`POST /api/v1/facility/`), then the registry link with the new facility.
   * A refused link leaves the facility created and says why in `link_error`.
   */
  createFacility: {
    path: "/api/v1/facility/",
    method: HttpMethod.POST,
    TRequest: {} as CreateFacilityRequest,
    TResponse: {} as CreateFacilityResponse,
    prepare: (call): PreparedCall => {
      const original = call.body as CreateFacilityRequest;
      const next: CreateCall = { ...call, body: original.care, original };
      return next;
    },
    transform: async (
      facility: { id: string; name: string } & Data,
      call,
    ): Promise<CreateFacilityResponse> => {
      const original = (call as CreateCall).original;
      if (!original?.registry_id) {
        return { facility, abdm: blankConfig(facility.id), registry: null };
      }
      const linked = await linkCreatedFacility(
        facility.id,
        original.registry_id,
        original.hip_name,
      );
      return {
        facility,
        abdm: linked.error
          ? { ...linked.config, last_error: linked.error }
          : linked.config,
        registry: linked.error ? null : (linked.config.hfr as AbdmHfrFacility),
        link_error: linked.error,
      };
    },
  },
  /** HFR search needs a facility in care_abdm_be: the URL's, else the last one opened. */
  hfrSearchForCreate: {
    path: "/registry/hfr/search/",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHfrSearchResult,
    prepare: (call) => {
      const q = call.query as Record<string, string>;
      return (activeFacility() ? to : own)(`${REGISTRY}/hfr/search/`, {
        map: () =>
          q.facility_id
            ? { hfr_id: q.facility_id }
            : { name: q.name, state: q.state, ownership: q.ownership },
      })({ ...call, query: {} });
    },
    transform: searchResult,
  },
  /** One HFR record as the CARE form's prefill (geo matched by name to CARE's organizations). */
  hfrPrefill: {
    path: "/registry/hfr/prefill/",
    method: HttpMethod.GET,
    TResponse: {} as FacilityPrefill,
    prepare: (call) => {
      const id = String(call.query.facility_id ?? "");
      return to(`${REGISTRY}/hfr/search/`, { map: () => ({ hfr_id: id }) })({
        ...call,
        query: {},
      });
    },
    transform: async (r: { results?: Data[] }) => {
      if (!r.results?.length) throw new Error("HFR has no facility with this ID.");
      return prefillFromRecord(toHfrFacility(r.results[0]));
    },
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

  // --- the caller's own HPR ID ---
  hprState: {
    path: "/registry/professional/me",
    method: HttpMethod.GET,
    TResponse: {} as HprState,
    prepare: own(PROFESSIONAL),
    transform: (r: { results?: BeProfessional[] }) =>
      hprState(r.results?.[0] ?? null),
  },
  hprVerifyId: {
    path: "/registry/hpr/search/",
    method: HttpMethod.GET,
    TResponse: {} as AbdmHprPublicRecord,
    prepare: own(`${REGISTRY}/hpr/search/`),
    transform: (r: Data): AbdmHprPublicRecord => ({
      hpr_id_number: formatHprNumber(str(r.hprIdNumber)),
      hpr_id: str(r.hprId),
      name: str(r.name),
      auth_methods: Array.isArray(r.authMethods) ? r.authMethods.map(String) : [],
      category_id: str(r.categoryId),
      sub_category_id: str(r.subCategoryId),
    }),
  },
  /** Password logs in at once; an OTP method answers a session the verify step continues. */
  hprLogin: {
    path: "/registry/hpr/auth/login",
    method: HttpMethod.POST,
    TRequest: {} as {
      method: "password" | "aadhaar_otp" | "mobile_otp";
      hpr_id: string;
      password?: string;
      mobile?: string;
    },
    TResponse: {} as HprState,
    prepare: (call) => {
      const b = call.body as {
        method: string;
        hpr_id: string;
        password?: string;
        mobile?: string;
      };
      return b.method === "password"
        ? own(`${REGISTRY}/hpr/auth/login_password/`, {
            map: () => ({ hpr_id: b.hpr_id, password: b.password }),
          })(call)
        : own(`${REGISTRY}/hpr/auth/request_otp/`, {
            map: () => ({
              hpr_id: b.hpr_id,
              method: b.method === "mobile_otp" ? "mobile" : "aadhaar",
              mobile: b.mobile ?? "",
            }),
          })(call);
    },
    transform: (r: unknown) => {
      if (isSession(r)) {
        save(LOGIN_KEY, r);
        return hprState();
      }
      save(LOGIN_KEY, null);
      return hprState(r as BeProfessional);
    },
  },
  hprLoginVerify: {
    path: "/registry/hpr/auth/verify_otp/",
    method: HttpMethod.POST,
    TRequest: {} as { login_id: string; otp: string },
    TResponse: {} as HprState,
    prepare: own(`${REGISTRY}/hpr/auth/verify_otp/`, {
      map: (b) => ({ session: b.login_id, otp: b.otp }),
    }),
    transform: (r: BeProfessional) => {
      save(LOGIN_KEY, null);
      return hprState(r);
    },
  },
  /** `logout` ends the HPR session; `unlink` removes the HPR ID from the CARE account. */
  hprSessionAction: {
    path: "/registry/hpr/session/{action}",
    method: HttpMethod.POST,
    TRequest: {} as Record<string, never>,
    TResponse: {} as HprState,
    prepare: (call) =>
      own(
        call.pathParams.action === "unlink"
          ? `${PROFESSIONAL}unlink/`
          : `${REGISTRY}/hpr/auth/logout/`,
        { map: () => ({}) },
      )(call),
    transform: () => {
      save(LOGIN_KEY, null);
      return hprState();
    },
  },
  /** HPID creation with Aadhaar: the server session's id is kept in sessionStorage. */
  hpidCreate: {
    path: "/registry/hpid/aadhaar/{action}",
    method: HttpMethod.POST,
    TRequest: {} as Partial<AbdmHpidFinishBody> & {
      mobile?: string;
      otp?: string;
      consent?: { version: string; language: string; accepted: boolean };
    },
    TResponse: {} as HprState,
    prepare: (call) => {
      const session = load<HpidHeld>(HPID_KEY)?.session.id;
      switch (call.pathParams.action) {
        case "start":
          return own(`${HPID}/generate_link/`, { map: (b) => ({ consent: b.consent }) })(call);
        case "poll":
          return own(`${HPID}/status/`, {
            method: HttpMethod.GET,
            map: () => ({ session }),
          })(call);
        case "mobile":
          return own(`${HPID}/mobile/`, {
            map: (b) => ({ session, mobile: b.mobile }),
          })(call);
        case "mobile-verify":
          return own(`${HPID}/verify_mobile_otp/`, {
            map: (b) => ({ session, otp: b.otp }),
          })(call);
        case "suggestions":
          return own(`${HPID}/suggestions/`, {
            method: HttpMethod.GET,
            map: () => ({ session }),
          })(call);
        case "finish":
          return own(`${HPID}/create_hpr_id/`, {
            map: (b) => ({ ...b, session }),
          })(call);
        default:
          // cancel: nothing to tell the server; read the record back.
          save(HPID_KEY, null);
          return own(PROFESSIONAL, { method: HttpMethod.GET, map: () => ({}) })(call);
      }
    },
    transform: (r: unknown, call) => {
      if (isSession(r)) {
        const prev = load<HpidHeld>(HPID_KEY);
        const otpSentAt =
          r.step === "mobile_otp_sent"
            ? (prev?.session.step === "mobile_otp_sent" && prev.otpSentAt) ||
              new Date().toISOString()
            : r.step === "aadhaar_verified"
              ? null
              : (prev?.otpSentAt ?? null);
        const held: HpidHeld = { session: r, otpSentAt };
        save(HPID_KEY, held);
        return hprState().then((s) => ({
          ...s,
          foundExisting: r.existing_account,
        }));
      }
      if (call.path.endsWith("/create_hpr_id/")) {
        save(HPID_KEY, null);
        return hprState(r as BeProfessional);
      }
      const list = (r as { results?: BeProfessional[] } | null)?.results;
      return hprState(list ? (list[0] ?? null) : undefined);
    },
  },
  /** Every member of the facility with their HPR ID state (facility admins). */
  facilityProfessionals: {
    path: "/registry/professional/members/",
    method: HttpMethod.GET,
    TResponse: {} as FacilityProfessional[],
    prepare: to(`${PROFESSIONAL}members/`),
    transform: (r: { results?: FacilityProfessional[] }) => r.results ?? [],
  },
  /**
   * HPID creation for a member, started by a facility admin (the member completes the Aadhaar
   * OTP). Same steps as `hpidCreate`; the session is held per member, the facility always sent.
   */
  hpidCreateForMember: {
    path: "/registry/hpid/aadhaar/{action}/member/{userId}",
    method: HttpMethod.POST,
    TRequest: {} as Partial<AbdmHpidFinishBody> & {
      mobile?: string;
      otp?: string;
      consent?: { version: string; language: string; accepted: boolean };
    },
    TResponse: {} as HprState,
    prepare: (call) => {
      const userId = String(call.pathParams.userId);
      const prepared = prepareMemberHpid(call, userId);
      // `to` drops pathParams; the transform needs the member and the facility back.
      const facility = String(
        (prepared.body as Data | undefined)?.facility ?? prepared.query.facility ?? "",
      );
      return { ...prepared, pathParams: { userId, facilityId: facility } };
    },
    transform: (r: unknown, call) => {
      const userId = String(call.pathParams.userId);
      const facilityId = String(call.pathParams.facilityId);
      if (isSession(r)) {
        const prev = load<HpidHeld>(memberHpidKey(userId));
        const otpSentAt =
          r.step === "mobile_otp_sent"
            ? (prev?.session.step === "mobile_otp_sent" && prev.otpSentAt) || new Date().toISOString()
            : r.step === "aadhaar_verified"
              ? null
              : (prev?.otpSentAt ?? null);
        save(memberHpidKey(userId), { session: r, otpSentAt });
        // An existing HPR account found on Aadhaar is linked by the server: read the member back.
        if (r.step === "completed") {
          return be<{ results: BeProfessional[] }>(
            HttpMethod.GET,
            PROFESSIONAL,
            { user: userId },
            facilityId,
          )
            .then((x) => memberHpidState(userId, x.results?.[0] ?? null))
            .then((s) => ({ ...s, foundExisting: r.existing_account }));
        }
        return memberHpidState(userId);
      }
      if (call.path.endsWith("/create_hpr_id/")) {
        save(memberHpidKey(userId), null);
        return memberHpidState(userId, r as BeProfessional);
      }
      const list = (r as { results?: BeProfessional[] } | null)?.results;
      return memberHpidState(userId, list ? (list[0] ?? null) : null);
    },
  },
  hprRegister: {
    path: "/registry/hpr/professional/register/",
    method: HttpMethod.POST,
    TRequest: {} as { practitioner: Record<string, unknown> },
    TResponse: {} as HprState,
    prepare: own(`${REGISTRY}/hpr/professional/register/`),
    transform: () => markRegistered(),
  },
  hprRegisterUpdate: {
    path: "/registry/hpr/professional/update_professional/",
    method: HttpMethod.POST,
    TRequest: {} as { practitioner: Record<string, unknown> },
    TResponse: {} as HprState,
    prepare: own(`${REGISTRY}/hpr/professional/update_professional/`),
    transform: () => markRegistered(),
  },
  hprDocuments: {
    path: "/registry/hpr/professional/documents/",
    method: HttpMethod.GET,
    TResponse: {} as { slots: AbdmDocumentSlot[] },
    prepare: own(`${REGISTRY}/hpr/professional/documents/`),
    transform: documentSlots,
  },
  hprUploadDocuments: {
    path: "/registry/hpr/professional/upload_documents/",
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
    prepare: own(`${REGISTRY}/hpr/professional/upload_documents/`, {
      map: (b) => ({
        documents: (b.documents as Data[]).map((d) => ({ ...d, data: [d.data] })),
      }),
    }),
    transform: (r: unknown) => {
      // HPR's answer is undocumented: every value becomes `{status, msg}` for the screen's line.
      const out: Record<string, { status: string; msg: string } | null> = {};
      const entries =
        r && typeof r === "object" && !Array.isArray(r)
          ? Object.entries(r as Data)
          : [["result", r] as [string, unknown]];
      for (const [k, v] of entries) {
        if (v === null || v === undefined || v === "") continue;
        if (typeof v === "object" && !Array.isArray(v)) {
          const o = v as Data;
          out[k] = {
            status: str(o.status ?? "ok"),
            msg: str(o.msg ?? o.message ?? JSON.stringify(o)),
          };
        } else out[k] = { status: "ok", msg: typeof v === "string" ? v : JSON.stringify(v) };
      }
      return out;
    },
  },
  /** Read the caller's record from HPR again (`hpr/profile/refresh/`), save it, show its details. */
  hprProfessionalInfo: {
    path: "/registry/hpr/profile/refresh/",
    method: HttpMethod.GET,
    TResponse: {} as Record<string, unknown>,
    prepare: own(`${REGISTRY}/hpr/profile/refresh/`, {
      method: HttpMethod.POST,
      map: () => ({}),
    }),
    transform: (r: BeProfessional) => r.hpr_details ?? {},
  },
  nhprMasters: {
    path: "/registry/masters/{kind}",
    method: HttpMethod.GET,
    TResponse: {} as { results: AbdmMasterRow[] },
    prepare: (call): PreparedCall => {
      const target = MASTERS[call.pathParams.kind];
      if (!target) throw new Error(`Unknown master list ${call.pathParams.kind}.`);
      const params = target.params(call.query as Record<string, string>);
      const facility = target.facility ? activeFacility() : undefined;
      return {
        ...call,
        path: target.path,
        method: HttpMethod.GET,
        pathParams: {},
        query: {
          ...(target.kind ? { kind: target.kind } : {}),
          ...params,
          ...(facility ? { facility } : {}),
        },
        body: undefined,
      };
    },
    transform: (r: unknown) => ({ results: masterRows(r) }),
  },

  // --- beyond upstream: what care_abdm_be adds ---
  /** Link an HPR ID without logging in (checked with HPR search); `user` for another member. */
  hprLinkId: {
    path: "/registry/professional/link/",
    method: HttpMethod.POST,
    TRequest: {} as { hpr_id: string; user?: string },
    TResponse: {} as BeProfessional,
    prepare: (call) =>
      (call.body as { user?: string }).user
        ? to(`${PROFESSIONAL}link/`)(call)
        : own(`${PROFESSIONAL}link/`)(call),
  },
  /** Another member's HPR ID (facility admins), from inside a facility. */
  professionalFor: {
    path: "/registry/professional/{user}",
    method: HttpMethod.GET,
    TResponse: {} as BeProfessional | null,
    prepare: (call) =>
      to(PROFESSIONAL, { map: () => ({ user: call.pathParams.user }) })(call),
    transform: (r: { results?: BeProfessional[] }) => r.results?.[0] ?? null,
  },
  professionalUnlinkFor: {
    path: "/registry/professional/unlink/",
    method: HttpMethod.POST,
    TRequest: {} as { user: string },
    TResponse: {} as { results: [] },
    prepare: to(`${PROFESSIONAL}unlink/`),
  },
  hprAccount: {
    path: "/registry/hpr/profile/account/",
    method: HttpMethod.GET,
    TResponse: {} as Record<string, unknown>,
    prepare: own(`${REGISTRY}/hpr/profile/account/`),
  },
  hprChangePassword: {
    path: "/registry/hpr/profile/change_password/",
    method: HttpMethod.POST,
    TRequest: {} as { old_password: string; new_password: string },
    TResponse: {} as Record<string, unknown>,
    prepare: own(`${REGISTRY}/hpr/profile/change_password/`),
  },
  hprRecoverPassword: {
    path: "/registry/hpr/profile/recover_password/",
    method: HttpMethod.POST,
    TRequest: {} as { hpr_id: string; method: "aadhaar" | "mobile" },
    TResponse: {} as BeRegistrySession,
    prepare: own(`${REGISTRY}/hpr/profile/recover_password/`),
  },
  hprResetPassword: {
    path: "/registry/hpr/profile/reset_password/",
    method: HttpMethod.POST,
    TRequest: {} as { session: string; otp: string; new_password: string },
    TResponse: {} as Record<string, unknown>,
    prepare: own(`${REGISTRY}/hpr/profile/reset_password/`),
  },
  hprRecoverIdRequest: {
    path: "/registry/hpr/recover/request_otp/",
    method: HttpMethod.POST,
    TRequest: {} as {
      method: "mobile" | "aadhaar";
      mobile?: string;
      aadhaar?: string;
    },
    TResponse: {} as BeRegistrySession,
    prepare: own(`${REGISTRY}/hpr/recover/request_otp/`),
  },
  hprRecoverIdVerify: {
    path: "/registry/hpr/recover/verify/",
    method: HttpMethod.POST,
    TRequest: {} as {
      session: string;
      otp: string;
      name?: string;
      gender?: string;
      year_of_birth?: string;
      month_of_birth?: string;
      day_of_birth?: string;
    },
    TResponse: {} as unknown,
    prepare: own(`${REGISTRY}/hpr/recover/verify/`),
  },
  hprContactMobileOtp: {
    path: "/registry/hpr/contact/mobile_otp/",
    method: HttpMethod.POST,
    TRequest: {} as { mobile: string; again?: boolean },
    TResponse: {} as BeRegistrySession,
    prepare: (call) => {
      const b = call.body as { mobile: string; again?: boolean };
      return own(
        `${REGISTRY}/hpr/contact/${b.again ? "regenerate_mobile_otp" : "mobile_otp"}/`,
        { map: () => ({ mobile: b.mobile }) },
      )(call);
    },
  },
  hprContactVerifyMobile: {
    path: "/registry/hpr/contact/verify_mobile_otp/",
    method: HttpMethod.POST,
    TRequest: {} as { session: string; otp: string },
    TResponse: {} as Record<string, unknown>,
    prepare: own(`${REGISTRY}/hpr/contact/verify_mobile_otp/`),
  },
  hprContactEmail: {
    path: "/registry/hpr/contact/email/",
    method: HttpMethod.POST,
    TRequest: {} as { email: string; again?: boolean },
    TResponse: {} as Record<string, unknown>,
    prepare: (call) => {
      const b = call.body as { email: string; again?: boolean };
      return own(
        `${REGISTRY}/hpr/contact/${b.again ? "resend_email" : "email"}/`,
        { map: () => ({ email: b.email }) },
      )(call);
    },
  },
  hprContactVerifyEmail: {
    path: "/registry/hpr/contact/verify_email/",
    method: HttpMethod.POST,
    TRequest: {} as { email: string; otp: string },
    TResponse: {} as Record<string, unknown>,
    prepare: own(`${REGISTRY}/hpr/contact/verify_email/`),
  },
});
