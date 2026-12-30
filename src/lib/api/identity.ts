/**
 * M1 (identity): `/api/care_abdm_be/identity/`.
 *
 * The screens thread a journey with `txnId`. care_abdm_be keeps ABDM's txnId server-side and
 * hands out an `AbhaSession` instead, so `txnId` here is the session id while a journey runs,
 * and the AbhaNumber id once it has produced an account (what `link_patient`, the card and the
 * profile routes take). `abhaRef` turns either into the AbhaNumber id.
 */
import { IDENTITY, careGet, isoToDmy, to } from "@/lib/api/be";
import type {
  AbhaAccount,
  AbhaAccountProfile,
  AbhaTransactionSummary,
  EnrolByAadhaarResponse,
  ExistingPatient,
  LoginCompleted,
  LoginOtpRequest,
  LoginVerifyResponse,
  PatientAbhaStatus,
} from "@/lib/careApi";
import { requireFacility } from "@/lib/facility";
import { HttpMethod, apiRoutes } from "@/lib/request";

// ---- care_abdm_be shapes ---------------------------------------------------------------------

/** `AbhaNumberRetrieveSpec` */
export type BeAbhaNumber = {
  id: string;
  abha_number: string | null;
  abha_address: string | null;
  name: string;
  gender: string;
  date_of_birth: string | null;
  year_of_birth: number | null;
  mobile: string;
  address: string;
  state_name: string;
  district_name: string;
  pincode: string;
  kyc_verified: boolean;
  status: string;
  patient: string | null;
  session_available: boolean;
  profile_update_allowed?: boolean;
  verified_session?: boolean;
  patient_prefill: {
    name: string;
    gender: string;
    date_of_birth: string | null;
    year_of_birth: number | null;
    phone_number: string;
    address: string;
    pincode: number | null;
  } | null;
  abha_addresses: string[];
};

/** `AbhaSessionSpec` */
export type BeAbhaSession = {
  id: string;
  session_type: "enrol" | "login" | "profile";
  step: string;
  auth_method: string;
  login_hint: string;
  expires_at: string;
  message: string | null;
  accounts: {
    index?: number;
    abha_number?: string;
    abha_address?: string;
    name?: string;
    gender?: string;
    status?: string;
    kyc_verified?: boolean;
    auth_methods?: string[];
  }[];
  abha: BeAbhaNumber | null;
  mobile_verification_required: boolean | null;
  qr_url: string | null;
  face_status: string | null;
  /** OTP resend (NHA: at most 2, 60 s apart); null when no OTP is pending. */
  resend_count?: number;
  resends_left?: number | null;
  resend_available_at?: string | null;
  /** Enrolment: whether the address step can run, the address suffix, and whether the account is new. */
  can_choose_address?: boolean | null;
  abha_address_suffix?: string | null;
  is_new?: boolean | null;
};

/** Where an OTP's resend stands, from the session (care_abdm_be enforces the same rule). */
export type ResendState = {
  count: number;
  left: number | null;
  availableAt: string | null;
};

export const toResend = (s: BeAbhaSession): ResendState => ({
  count: s.resend_count ?? 0,
  left: s.resends_left ?? null,
  availableAt: s.resend_available_at ?? null,
});

/** The version of NHA's ABHA consent screen the desk shows (care_abdm_be ABDM_ABHA_CONSENT_VERSION). */
export const ABHA_CONSENT_VERSION = "1.4";

/** What the consent screen collected: the clauses ticked and the beneficiary named on it. */
export type AbhaConsentPayload = {
  version: string;
  clauses: string[];
  beneficiary_name?: string;
};

/** An account Find ABHA by mobile listed (masked number), before any OTP. */
export type MobileSearchAccount = {
  index: string;
  abhaNumber?: string;
  abhaAddress?: string;
  name?: string;
  gender?: string;
  kycVerified?: boolean;
  authMethods?: string[];
};

/** What the ABHA address search says about an address, before any OTP. */
export type AddressSearchResult = {
  abhaAddress: string;
  name?: string | null;
  authMethods: string[];
  blockedAuthMethods: string[];
};

// ---- session id -> AbhaNumber id ---------------------------------------------------------------

const abhaBySession = new Map<string, string>();

function remember(s: BeAbhaSession) {
  if (s.abha?.id) abhaBySession.set(s.id, s.abha.id);
  return s;
}

/** The AbhaNumber id behind a session id (or the id itself when it already is one). */
export const abhaRef = (ref: string) => abhaBySession.get(ref) ?? ref;

// ---- mapping into the screens' shapes ----------------------------------------------------------

const tenDigits = (phone?: string | null) => {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : undefined;
};

export function toProfile(a: BeAbhaNumber): AbhaAccountProfile {
  const [y, m, d] = (a.date_of_birth ?? "").split("-");
  return {
    ABHANumber: a.abha_number ?? undefined,
    name: a.name || undefined,
    gender: a.gender || undefined,
    dob: isoToDmy(a.date_of_birth),
    dayOfBirth: d,
    monthOfBirth: m,
    yearOfBirth: y ?? (a.year_of_birth ? String(a.year_of_birth) : undefined),
    // The registration form writes `+91<mobile>`: only a whole number, never a masked one.
    mobile: tenDigits(a.patient_prefill?.phone_number),
    address: a.address || undefined,
    districtName: a.district_name || undefined,
    stateName: a.state_name || undefined,
    pinCode: a.pincode || undefined,
    kycVerified: a.kyc_verified,
    preferredAbhaAddress: a.abha_address ?? undefined,
    phrAddress: a.abha_addresses,
    abhaStatus: a.status || undefined,
    status: a.status || undefined,
  };
}

async function existingPatient(
  a: BeAbhaNumber | null,
): Promise<ExistingPatient | null> {
  if (!a?.patient) return null;
  try {
    const p = await careGet<ExistingPatient>(`/api/v1/patient/${a.patient}/`);
    return {
      id: a.patient,
      name: p.name,
      phone_number: p.phone_number,
      date_of_birth: p.date_of_birth ?? null,
      year_of_birth: p.year_of_birth ?? null,
      gender: p.gender,
    };
  } catch {
    // Linked to a patient this user cannot read: still not a new registration.
    return {
      id: a.patient,
      name: "",
      phone_number: "",
      date_of_birth: null,
      year_of_birth: null,
      gender: "",
    };
  }
}

const toAccount = (x: BeAbhaSession["accounts"][number]): AbhaAccount => ({
  ABHANumber: x.abha_number ?? "",
  preferredAbhaAddress: x.abha_address,
  name: x.name,
  gender: x.gender,
  status: x.status,
  kycVerified: x.kyc_verified,
});

/** An enrolment answer (any method) in the wizard's shape. */
export function toEnrolResult(s: BeAbhaSession): EnrolByAadhaarResponse {
  return {
    txnId: s.id,
    message: s.message ?? undefined,
    ABHAProfile: s.abha ? toProfile(s.abha) : undefined,
    mobileVerificationRequired: Boolean(s.mobile_verification_required),
    isNew: s.is_new ?? undefined,
    canChooseAddress: s.can_choose_address !== false,
    completed: s.step === "completed",
    abhaId: s.abha?.id,
    addressSuffix: s.abha_address_suffix ?? undefined,
  };
}

async function completed(s: BeAbhaSession): Promise<LoginCompleted> {
  const a = s.abha!;
  return {
    txnId: a.id,
    authResult: "success",
    completed: true,
    ABHANumber: a.abha_number ?? "",
    preferredAbhaAddress: a.abha_address ?? "",
    name: a.name,
    profile: toProfile(a),
    existingPatient: await existingPatient(a),
  };
}

export function toPatientStatus(
  a: BeAbhaNumber | undefined,
): PatientAbhaStatus {
  if (!a) {
    return {
      linked: false,
      abha_number: null,
      abha_address: null,
      abha_linked_at: null,
      abha_source: null,
      kyc_verified: null,
      profile: null,
      card_available: false,
      profile_update_allowed: false,
      verified_session: false,
    };
  }
  return {
    id: a.id,
    linked: Boolean(a.patient),
    abha_number: a.abha_number,
    abha_address: a.abha_address,
    abha_addresses: a.abha_addresses,
    abha_linked_at: null,
    abha_source: null,
    kyc_verified: a.kyc_verified,
    profile: {
      name: a.name,
      gender: a.gender,
      dob:
        isoToDmy(a.date_of_birth) ??
        (a.year_of_birth ? String(a.year_of_birth) : undefined),
      mobile: a.mobile,
      abhaStatus: a.status,
    },
    card_available: a.session_available,
    profile_update_allowed: Boolean(a.profile_update_allowed),
    verified_session: Boolean(a.verified_session),
  };
}

const session = ({ txn_id, ...rest }: Record<string, unknown>) => ({
  session: txn_id,
  ...rest,
});

// ---- routes ------------------------------------------------------------------------------------

export const identityRoutes = apiRoutes({
  // --- Enrolment by Aadhaar OTP ---
  requestAadhaarOtp: {
    path: `${IDENTITY}/abha/enrol/request_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { aadhaar_number: string; consent: AbhaConsentPayload },
    TResponse: {} as { txnId: string; message: string; resend: ResendState },
    prepare: to(`${IDENTITY}/abha/enrol/request_otp/`, {
      map: (b) => ({ aadhaar: b.aadhaar_number, consent: b.consent }),
    }),
    transform: (s: BeAbhaSession) => ({
      txnId: s.id,
      message: s.message ?? "",
      resend: toResend(s),
    }),
  },
  /** Resend the pending enrolment OTP (Aadhaar or mobile) with the first send's txnId. */
  resendEnrolOtp: {
    path: `${IDENTITY}/abha/enrol/resend_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; aadhaar?: string },
    TResponse: {} as { txnId: string; message: string; resend: ResendState },
    prepare: to(`${IDENTITY}/abha/enrol/resend_otp/`, { map: session }),
    transform: (s: BeAbhaSession) => ({
      txnId: s.id,
      message: s.message ?? "",
      resend: toResend(s),
    }),
  },
  enrolByAadhaar: {
    path: `${IDENTITY}/abha/enrol/verify_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; otp: string; mobile: string },
    TResponse: {} as EnrolByAadhaarResponse,
    prepare: to(`${IDENTITY}/abha/enrol/verify_otp/`, { map: session }),
    transform: (s: BeAbhaSession): EnrolByAadhaarResponse => {
      remember(s);
      return toEnrolResult(s);
    },
  },
  requestMobileOtp: {
    path: `${IDENTITY}/abha/enrol/request_mobile_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; mobile: string },
    TResponse: {} as { txnId: string; message: string; resend: ResendState },
    prepare: to(`${IDENTITY}/abha/enrol/request_mobile_otp/`, { map: session }),
    transform: (s: BeAbhaSession) => ({
      txnId: remember(s).id,
      message: s.message ?? "",
      resend: toResend(s),
    }),
  },
  verifyMobileOtp: {
    path: `${IDENTITY}/abha/enrol/verify_mobile_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; otp: string },
    TResponse: {} as {
      txnId: string;
      authResult: string;
      message: string;
      accounts?: unknown[];
    },
    prepare: to(`${IDENTITY}/abha/enrol/verify_mobile_otp/`, { map: session }),
    transform: (s: BeAbhaSession) => ({
      txnId: remember(s).id,
      authResult: "success",
      message: s.message ?? "",
    }),
  },
  addressSuggestions: {
    path: `${IDENTITY}/abha/enrol/address_suggestions/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string },
    TResponse: {} as {
      txnId: string;
      abhaAddressList: string[];
      suffix?: string;
    },
    prepare: to(`${IDENTITY}/abha/enrol/address_suggestions/`, {
      method: HttpMethod.GET,
      map: session,
    }),
    transform: (r: { suggestions: string[]; suffix?: string }, call) => ({
      txnId: String(call.query.session ?? ""),
      abhaAddressList: r.suggestions ?? [],
      suffix: r.suffix,
    }),
  },
  /** Go on with the address the account already has (CRT_ABHA_112), instead of creating one. */
  skipAbhaAddress: {
    path: `${IDENTITY}/abha/enrol/skip_address/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string },
    TResponse: {} as {
      txnId?: string;
      healthIdNumber: string;
      preferredAbhaAddress?: string;
    },
    prepare: to(`${IDENTITY}/abha/enrol/skip_address/`, { map: session }),
    transform: (s: BeAbhaSession) => {
      remember(s);
      return {
        txnId: s.abha?.id ?? s.id,
        healthIdNumber: s.abha?.abha_number ?? "",
        preferredAbhaAddress: s.abha?.abha_address ?? undefined,
      };
    },
  },
  claimAbhaAddress: {
    path: `${IDENTITY}/abha/enrol/create_address/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; abha_address: string },
    TResponse: {} as {
      txnId?: string;
      healthIdNumber: string;
      preferredAbhaAddress?: string;
    },
    prepare: to(`${IDENTITY}/abha/enrol/create_address/`, { map: session }),
    transform: (s: BeAbhaSession) => {
      remember(s);
      return {
        txnId: s.abha?.id ?? s.id,
        healthIdNumber: s.abha?.abha_number ?? "",
        preferredAbhaAddress: s.abha?.abha_address ?? undefined,
      };
    },
  },
  // --- Login to an existing ABHA ---
  loginRequestOtp: {
    path: `${IDENTITY}/abha/login/request_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as LoginOtpRequest,
    TResponse: {} as { txnId: string; message: string; resend: ResendState },
    prepare: to(`${IDENTITY}/abha/login/request_otp/`, {
      map: (b) => ({
        hint: b.hint,
        value: b.login_id,
        otp_system: b.otp_system ?? "abdm",
      }),
    }),
    transform: (s: BeAbhaSession) => ({
      txnId: s.id,
      message: s.message ?? "",
      resend: toResend(s),
    }),
  },
  /** Resend a login's OTP (identifier login or Find by mobile) with the first send's txnId. */
  resendLoginOtp: {
    path: `${IDENTITY}/abha/login/resend_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; aadhaar?: string },
    TResponse: {} as { txnId: string; message: string; resend: ResendState },
    prepare: to(`${IDENTITY}/abha/login/resend_otp/`, { map: session }),
    transform: (s: BeAbhaSession) => ({
      txnId: s.id,
      message: s.message ?? "",
      resend: toResend(s),
    }),
  },
  // --- Find ABHA by mobile: list the accounts first, then the chosen one's OTP (VRFY_ABHA_301-308) ---
  searchMobile: {
    path: `${IDENTITY}/abha/login/search_mobile/`,
    method: HttpMethod.POST,
    TRequest: {} as { mobile: string },
    TResponse: {} as { txnId: string; accounts: MobileSearchAccount[] },
    prepare: to(`${IDENTITY}/abha/login/search_mobile/`),
    transform: (s: BeAbhaSession) => ({
      txnId: s.id,
      accounts: s.accounts.map((a) => ({
        index: String(a.index ?? ""),
        abhaNumber: a.abha_number,
        abhaAddress: a.abha_address,
        name: a.name,
        gender: a.gender,
        kycVerified: a.kyc_verified,
        authMethods: a.auth_methods,
      })),
    }),
  },
  searchRequestOtp: {
    path: `${IDENTITY}/abha/login/search_request_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as {
      txn_id: string;
      index: string;
      method: "mobile_otp" | "aadhaar_otp";
    },
    TResponse: {} as { txnId: string; message: string; resend: ResendState },
    prepare: to(`${IDENTITY}/abha/login/search_request_otp/`, {
      map: session,
    }),
    transform: (s: BeAbhaSession) => ({
      txnId: s.id,
      message: s.message ?? "",
      resend: toResend(s),
    }),
  },
  /** ABHA address login: the methods the address allows, before any OTP (VRFY_ABHA_102, 202). */
  searchAbhaAddress: {
    path: `${IDENTITY}/abha/login/search_address/`,
    method: HttpMethod.POST,
    TRequest: {} as { abha_address: string },
    TResponse: {} as AddressSearchResult,
    prepare: to(`${IDENTITY}/abha/login/search_address/`),
    transform: (r: {
      abha_address: string;
      name?: string | null;
      auth_methods?: string[] | null;
      blocked_auth_methods?: string[] | null;
    }) => ({
      abhaAddress: r.abha_address,
      name: r.name,
      authMethods: r.auth_methods ?? [],
      blockedAuthMethods: r.blocked_auth_methods ?? [],
    }),
  },
  loginVerifyOtp: {
    path: `${IDENTITY}/abha/login/verify_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; otp: string },
    TResponse: {} as LoginVerifyResponse,
    prepare: to(`${IDENTITY}/abha/login/verify_otp/`, { map: session }),
    transform: async (s: BeAbhaSession): Promise<LoginVerifyResponse> => {
      remember(s);
      if (s.step === "completed" && s.abha) return completed(s);
      return {
        txnId: s.id,
        authResult: "success",
        message: s.message ?? undefined,
        completed: false,
        accounts: s.accounts.map(toAccount),
      };
    },
  },
  loginSelectAccount: {
    path: `${IDENTITY}/abha/login/choose_account/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; abha_number: string },
    TResponse: {} as LoginCompleted,
    prepare: to(`${IDENTITY}/abha/login/choose_account/`, { map: session }),
    transform: (s: BeAbhaSession) => completed(remember(s)),
  },
  /** The registration hand-off: `?abdm_txn=` carries the AbhaNumber id. */
  transaction: {
    path: `${IDENTITY}/abha_number/{txnId}/`,
    method: HttpMethod.GET,
    TResponse: {} as AbhaTransactionSummary,
    prepare: (call) =>
      to(`${IDENTITY}/abha_number/${abhaRef(call.pathParams.txnId)}/`)(call),
    transform: async (a: BeAbhaNumber): Promise<AbhaTransactionSummary> => ({
      txnId: a.id,
      kind: "login_abha_number",
      ABHANumber: a.abha_number ?? "",
      preferredAbhaAddress: a.abha_address ?? "",
      isNew: null,
      profile: toProfile(a),
      patient: a.patient,
      linkedAt: null,
      sessionAvailable: a.session_available,
      existingPatient: await existingPatient(a),
    }),
  },
  /** CARE patients without an ABHA who match this one on mobile, name, gender and birth year. */
  abhaPatientMatches: {
    path: `${IDENTITY}/abha_number/{txnId}/matching_patients/`,
    method: HttpMethod.GET,
    TResponse: {} as ExistingPatient[],
    prepare: (call) =>
      to(
        `${IDENTITY}/abha_number/${abhaRef(call.pathParams.txnId)}/matching_patients/`,
      )(call),
    transform: (r: { results: ExistingPatient[] }) => r.results,
  },
  // --- Patient-scoped ---
  patientAbha: {
    path: `${IDENTITY}/abha_number/?patient={patientId}`,
    method: HttpMethod.GET,
    TResponse: {} as PatientAbhaStatus,
    prepare: (call) =>
      to(`${IDENTITY}/abha_number/`, {
        map: () => ({ patient: call.pathParams.patientId }),
      })(call),
    transform: (r: { results: BeAbhaNumber[] }) =>
      toPatientStatus(r.results[0]),
  },
  patientAbhaLink: {
    path: `${IDENTITY}/abha_number/link_patient/?patient={patientId}`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string },
    TResponse: {} as PatientAbhaStatus,
    prepare: (call) => {
      const { txn_id } = call.body as { txn_id: string };
      return to(`${IDENTITY}/abha_number/${abhaRef(txn_id)}/link_patient/`, {
        map: () => ({ patient: call.pathParams.patientId }),
      })(call);
    },
    transform: (a: BeAbhaNumber) => toPatientStatus(a),
  },
});

export type ScanShareTokenPatient = {
  id: string;
  name: string;
  phone_number?: string;
  gender?: string;
  date_of_birth?: string | null;
  year_of_birth?: number | null;
  token: { id: string; number: number; status: string } & Record<
    string,
    unknown
  >;
};

export type CounterQr = { hip_id: string; counter: string; url: string };

export type ScanShareResourceType = "location" | "healthcare_service";

export type ScanShareTokenCategory = {
  id: string;
  name: string;
  shorthand: string;
};

/** A Scan & Share QR (care_abdm_be `identity/abha/counters/`): a counter code tied to 1 queue. */
export type ScanShareCounter = {
  id: string;
  code: string;
  name: string;
  resource: { type: ScanShareResourceType; id: string | null; name: string };
  category: ScanShareTokenCategory | null;
  hip_id: string | null;
  /** The PHR app URL the QR encodes; null until the facility is a registered HIP. */
  url: string | null;
  created_date: string;
};

export type ScanShareCounterCreate = {
  code: string;
  name?: string;
  resource_type: ScanShareResourceType;
  resource_id: string;
  category?: string | null;
};

/** One profile shared at a QR today, with the CARE token it got. */
export type ScanShareArrival = {
  id: string;
  created_date: string;
  status: "pending" | "acknowledged" | "failed";
  is_existing_patient: boolean;
  abha_address: string;
  patient: { id: string; name: string } | null;
  token: {
    id: string;
    number: number;
    status: string;
    category: ScanShareTokenCategory | null;
    queue: { id: string; name: string };
  } | null;
};

/** CARE renders a token as `<category shorthand>-<number padded to 3>` (care_fe renderTokenNumber). */
export const tokenLabel = (token: {
  number: number;
  category?: { shorthand?: string } | null;
}) =>
  token.category?.shorthand
    ? `${token.category.shorthand}-${String(token.number).padStart(3, "0")}`
    : String(token.number);

/** A host (CARE core) list row: a location, healthcare service or token category. */
export type CareNamedRow = {
  id: string;
  name: string;
  shorthand?: string;
  default?: boolean;
};

export const scanShareRoutes = apiRoutes({
  /** The patient behind an open Scan & Share token of today's queue (`counter` narrows it to 1 QR). */
  scanShareByToken: {
    path: `${IDENTITY}/abha/fetch_by_token/`,
    method: HttpMethod.GET,
    TResponse: {} as ScanShareTokenPatient,
    prepare: to(`${IDENTITY}/abha/fetch_by_token/`),
  },
  /** The facility's Scan & Share QRs. */
  listCounters: {
    path: `${IDENTITY}/abha/counters/`,
    method: HttpMethod.GET,
    TResponse: {} as { results: ScanShareCounter[] },
    prepare: to(`${IDENTITY}/abha/counters/`),
  },
  /** A new QR for a location or healthcare service (ABDM managers). */
  createCounter: {
    path: `${IDENTITY}/abha/counters/`,
    method: HttpMethod.POST,
    TRequest: {} as ScanShareCounterCreate,
    TResponse: {} as ScanShareCounter,
    prepare: to(`${IDENTITY}/abha/counters/`),
  },
  /** Remove a QR; a share at its code then goes to the plugin's own ABDM queue. */
  deleteCounter: {
    path: `${IDENTITY}/abha/counters/{counterId}/`,
    method: HttpMethod.DELETE,
    TResponse: null as null,
    prepare: (call) => {
      const prepared = to(`${IDENTITY}/abha/counters/{counterId}/`, {
        method: HttpMethod.GET,
      })(call);
      return { ...prepared, method: HttpMethod.DELETE };
    },
  },
  /** Today's profiles shared at 1 QR, newest first. */
  counterShares: {
    path: `${IDENTITY}/abha/counters/{counterId}/shares/`,
    method: HttpMethod.GET,
    TResponse: {} as { results: ScanShareArrival[] },
    prepare: to(`${IDENTITY}/abha/counters/{counterId}/shares/`),
  },
  /** Host routes for the QR form's pickers. */
  careLocations: {
    path: "/api/v1/facility/{facilityId}/location/",
    method: HttpMethod.GET,
    TResponse: {} as { results: CareNamedRow[] },
  },
  careHealthcareServices: {
    path: "/api/v1/facility/{facilityId}/healthcare_service/",
    method: HttpMethod.GET,
    TResponse: {} as { results: CareNamedRow[] },
  },
  careTokenCategories: {
    path: "/api/v1/facility/{facilityId}/token/category/",
    method: HttpMethod.GET,
    TResponse: {} as { results: CareNamedRow[] },
  },
  /** The PHR-app URL a counter QR encodes. */
  counterQr: {
    path: `${IDENTITY}/abha/counter_qr/`,
    method: HttpMethod.GET,
    TResponse: {} as CounterQr,
    prepare: to(`${IDENTITY}/abha/counter_qr/`),
  },
});

export type BeChildProfile = {
  abha_number: string | null;
  abha_address: string | null;
  name: string;
  gender: string;
  date_of_birth: string | null;
  year_of_birth: number | null;
  kyc_verified: boolean;
  status: string;
};

const ACCOUNT = `${IDENTITY}/abha_number/{abhaId}`;

/** Changes to a linked ABHA (care_abdm_be features the upstream screens never had). */
export const abhaAccountRoutes = apiRoutes({
  refreshProfile: {
    path: `${ACCOUNT}/refresh_profile/`,
    method: HttpMethod.POST,
    TResponse: {} as BeAbhaNumber,
    prepare: to(`${ACCOUNT}/refresh_profile/`),
  },
  unlinkPatient: {
    path: `${ACCOUNT}/unlink_patient/`,
    method: HttpMethod.POST,
    TResponse: {} as BeAbhaNumber,
    prepare: to(`${ACCOUNT}/unlink_patient/`),
  },
  updateProfile: {
    path: `${ACCOUNT}/update_profile/`,
    method: HttpMethod.POST,
    TRequest: {} as {
      name?: string;
      date_of_birth?: string;
      gender?: string;
      /** A new photo, base64 JPEG. Without it the current one is kept (`keep_photo`). */
      profile_photo?: string;
      keep_photo?: boolean;
    },
    TResponse: {} as BeAbhaNumber,
    prepare: to(`${ACCOUNT}/update_profile/`),
  },
  changeMobileOtp: {
    path: `${ACCOUNT}/request_mobile_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { mobile: string },
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ACCOUNT}/request_mobile_otp/`),
  },
  changeMobileVerify: {
    path: `${ACCOUNT}/verify_mobile_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { session: string; otp: string },
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ACCOUNT}/verify_mobile_otp/`),
  },
  resendAccountOtp: {
    path: `${ACCOUNT}/resend_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { session: string; aadhaar?: string },
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ACCOUNT}/resend_otp/`),
  },
  kycOtp: {
    path: `${ACCOUNT}/kyc_request_otp/`,
    method: HttpMethod.POST,
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ACCOUNT}/kyc_request_otp/`),
  },
  kycVerify: {
    path: `${ACCOUNT}/kyc_verify_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { session: string; otp: string },
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ACCOUNT}/kyc_verify_otp/`),
  },
  children: {
    path: `${IDENTITY}/abha/child/?parent={abhaId}`,
    method: HttpMethod.GET,
    TResponse: {} as { results: BeChildProfile[] },
    prepare: (call) =>
      to(`${IDENTITY}/abha/child/`, {
        map: () => ({ parent: call.pathParams.abhaId }),
      })(call),
  },
  createChild: {
    path: `${IDENTITY}/abha/child/`,
    method: HttpMethod.POST,
    TRequest: {} as {
      parent: string;
      name: string;
      date_of_birth: string;
      gender: string;
      parent_consent: boolean;
    },
    TResponse: {} as BeAbhaNumber,
    prepare: to(`${IDENTITY}/abha/child/`),
  },
  benefits: {
    path: `${IDENTITY}/abha/benefit/?abha_number={abhaNumber}`,
    method: HttpMethod.GET,
    TResponse: {} as unknown,
    prepare: (call) =>
      to(`${IDENTITY}/abha/benefit/`, {
        map: () => ({ abha_number: call.pathParams.abhaNumber }),
      })(call),
  },
});

const ENROL = `${IDENTITY}/abha/enrol`;

/**
 * Enrolment and login methods beyond Aadhaar OTP (care_abdm_be): face in the ABHA app,
 * fingerprint or iris from a UIDAI RD device, and demographic details.
 * Each answers the raw `AbhaSession`; the wizard carries on from it.
 */
export const abhaMethodRoutes = apiRoutes({
  enrolFaceInit: {
    path: `${ENROL}/face_init/`,
    method: HttpMethod.POST,
    TRequest: {} as { consent: AbhaConsentPayload },
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ENROL}/face_init/`),
    transform: (s: BeAbhaSession) => remember(s),
  },
  enrolFaceStatus: {
    path: `${ENROL}/face_status/?session={session}`,
    method: HttpMethod.GET,
    TResponse: {} as BeAbhaSession,
    prepare: (call) =>
      to(`${ENROL}/face_status/`, {
        map: () => ({ session: call.pathParams.session }),
      })(call),
  },
  enrolFaceComplete: {
    path: `${ENROL}/face_complete/`,
    method: HttpMethod.POST,
    TRequest: {} as { session: string; aadhaar: string; mobile?: string },
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ENROL}/face_complete/`),
    transform: (s: BeAbhaSession) => remember(s),
  },
  enrolBiometric: {
    path: `${ENROL}/biometric/`,
    method: HttpMethod.POST,
    TRequest: {} as {
      aadhaar: string;
      consent: AbhaConsentPayload;
      modality: "fingerprint" | "iris";
      pid: string;
      mobile?: string;
    },
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ENROL}/biometric/`),
    transform: (s: BeAbhaSession) => remember(s),
  },
  enrolDemographic: {
    path: `${ENROL}/demographic/`,
    method: HttpMethod.POST,
    TRequest: {} as {
      aadhaar: string;
      consent: AbhaConsentPayload;
      name: string;
      date_of_birth: string;
      gender: string;
      state_code: string;
      district_code: string;
      mobile?: string;
      pincode?: string;
      address?: string;
    },
    TResponse: {} as BeAbhaSession,
    prepare: to(`${ENROL}/demographic/`),
    transform: (s: BeAbhaSession) => remember(s),
  },
  /** LGD states and districts (HFR masters), for demographic enrolment. */
  lgdStates: {
    path: `/api/care_abdm_be/registry/hfr/masters/?kind=hfr-states`,
    method: HttpMethod.GET,
    TResponse: {} as unknown,
    prepare: to(`/api/care_abdm_be/registry/hfr/masters/`, {
      map: () => ({ kind: "hfr-states" }),
    }),
  },
  lgdDistricts: {
    path: `/api/care_abdm_be/registry/hfr/masters/?kind=hfr-districts&stateCode={stateCode}`,
    method: HttpMethod.GET,
    TResponse: {} as unknown,
    prepare: (call) =>
      to(`/api/care_abdm_be/registry/hfr/masters/`, {
        map: () => ({
          kind: "hfr-districts",
          stateCode: call.pathParams.stateCode,
        }),
      })(call),
  },
});

/** Card and QR are images; the panel fetches them with the CARE token. */
export const abhaFileUrl = (abhaId: string, kind: "card" | "qr_code") =>
  `${IDENTITY}/abha_number/${abhaId}/${kind}/?facility=${requireFacility()}`;
