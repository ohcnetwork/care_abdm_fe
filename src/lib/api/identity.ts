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
    TRequest: {} as { aadhaar_number: string; consent: boolean },
    TResponse: {} as { txnId: string; message: string },
    prepare: to(`${IDENTITY}/abha/enrol/request_otp/`, {
      map: (b) => ({ aadhaar: b.aadhaar_number, consent: b.consent }),
    }),
    transform: (s: BeAbhaSession) => ({
      txnId: s.id,
      message: s.message ?? "",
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
      return {
        txnId: s.id,
        message: s.message ?? undefined,
        ABHAProfile: s.abha ? toProfile(s.abha) : undefined,
        mobileVerificationRequired: Boolean(s.mobile_verification_required),
      };
    },
  },
  requestMobileOtp: {
    path: `${IDENTITY}/abha/enrol/request_mobile_otp/`,
    method: HttpMethod.POST,
    TRequest: {} as { txn_id: string; mobile: string },
    TResponse: {} as { txnId: string; message: string },
    prepare: to(`${IDENTITY}/abha/enrol/request_mobile_otp/`, { map: session }),
    transform: (s: BeAbhaSession) => ({
      txnId: remember(s).id,
      message: s.message ?? "",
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
    TResponse: {} as { txnId: string; abhaAddressList: string[] },
    prepare: to(`${IDENTITY}/abha/enrol/address_suggestions/`, {
      method: HttpMethod.GET,
      map: session,
    }),
    transform: (r: { suggestions: string[] }, call) => ({
      txnId: String(call.query.session ?? ""),
      abhaAddressList: r.suggestions ?? [],
    }),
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
    TResponse: {} as { txnId: string; message: string },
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

export const scanShareRoutes = apiRoutes({
  /** The patient behind an open Scan & Share token of today's queue. */
  scanShareByToken: {
    path: `${IDENTITY}/abha/fetch_by_token/`,
    method: HttpMethod.GET,
    TResponse: {} as ScanShareTokenPatient,
    prepare: to(`${IDENTITY}/abha/fetch_by_token/`),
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
    TRequest: {} as { consent: boolean },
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
      consent: boolean;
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
      consent: boolean;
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
