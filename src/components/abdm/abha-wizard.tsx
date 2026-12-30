import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import AadhaarField, {
  aadhaarDigits,
  aadhaarValid,
} from "@/components/abdm/abha-aadhaar-field";
import AbhaAddressField, {
  addressValid,
} from "@/components/abdm/abha-address-field";
import AltEnrolPanel, {
  type EnrolMethod,
  EnrolMethodPicker,
} from "@/components/abdm/abha-alt-enrol";
import AbhaCardDialog from "@/components/abdm/abha-card";
import AbhaConsent, {
  consentComplete,
  consentPayload,
} from "@/components/abdm/abha-consent";
import { OtpField, ResendTimer } from "@/components/abdm/otp-field";
import {
  type AddressSearchResult,
  type BeAbhaSession,
  type MobileSearchAccount,
  type ResendState,
  toEnrolResult,
} from "@/lib/api/identity";
import { useTranslation } from "@/hooks/use-translation";
import careApi, {
  type AbdmRelayError,
  type AbhaAccount,
  type AbhaAccountProfile,
  type AbhaSource,
  type EnrolByAadhaarResponse,
  type ExistingPatient,
  type LoginCompleted,
  type LoginHint,
  type OtpSystem,
} from "@/lib/careApi";
import { HttpError, mutate } from "@/lib/request";
import { cn } from "@/lib/utils";
import { useMutation } from "@tanstack/react-query";
import {
  AtSign,
  CheckCircle2,
  ChevronLeft,
  CreditCard,
  Fingerprint,
  Smartphone,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

/**
 * One dialog, two journeys (NHA M1):
 *   create — consent, Aadhaar (OTP, face, biometric or demographic) → [mobile OTP] →
 *            ABHA address → done (profile and card).
 *   link   — verify an existing ABHA:
 *            · mobile: Find ABHA by mobile. The accounts on the number are listed first, the
 *              desk picks one, and only then is the OTP sent to it (VRFY_ABHA_301-308).
 *            · ABHA number: an OTP to the ABHA mobile or the Aadhaar mobile (VRFY_ABHA_101, 201).
 *            · ABHA address: the address is searched first and only the login methods it lists
 *              in `authMethods` are offered (VRFY_ABHA_102, 202).
 *            · Aadhaar: an OTP to the Aadhaar mobile (VRFY_ABHA_401-405).
 * Every OTP follows NHA's resend rule (2 resends, 60 s apart, counter, NHA's message on the
 * third; care_abdm_be reuses the first send's txnId and enforces the same limit), and a message
 * ABDM returns is shown as it came. A login that finds no ABHA (`ABDM-1114`, or no account on a
 * mobile) offers to create one with what the desk already typed.
 * The browser only talks to care_abdm_be; ABDM's txnId and tokens never reach it.
 */

export type AbhaWizardResult = {
  txnId: string;
  abhaNumber?: string;
  abhaAddress?: string;
  profile?: AbhaAccountProfile;
  source: AbhaSource;
  /** Set on login when this ABHA is already linked to a Care patient. */
  existingPatient?: ExistingPatient | null;
};

type Mode = "choose" | "create" | "link";
type CreateStep = "aadhaar" | "otp" | "mobile-otp" | "address" | "done";
type LinkStep =
  "identify" | "search-results" | "methods" | "otp" | "accounts" | "done";

const LOGIN_HINTS: LoginHint[] = [
  "mobile",
  "abha-number",
  "abha-address",
  "aadhaar",
];

const SOURCE_BY_HINT: Record<LoginHint, AbhaSource> = {
  mobile: "login_mobile",
  "abha-number": "login_abha_number",
  "abha-address": "login_abha_address",
  aadhaar: "login_aadhaar",
};

const RESEND_LIMIT = 2;
const NO_RESEND: ResendState = { count: 0, left: null, availableAt: null };

/** An ABHA number login may use either OTP system; both are mandatory routes (VRFY_ABHA_101, 201). */
const defaultOtpSystem = (h: LoginHint): OtpSystem =>
  h === "aadhaar" ? "aadhaar" : "abdm";

/**
 * The OTP systems an ABHA address offers, from the search's `authMethods` (e.g. `MOBILE_OTP`,
 * `AADHAAR_OTP`). Methods this desk has no route for (password, biometric, ...) are left out;
 * nothing the search did not list is ever offered.
 */
function addressOtpSystems(methods: string[]): OtpSystem[] {
  const found = new Set<OtpSystem>();
  for (const m of methods.map((x) => x.toUpperCase())) {
    if (m.includes("OTP") && m.includes("AADHAAR")) found.add("aadhaar");
    else if (m.includes("OTP") && (m.includes("MOBILE") || m === "OTP"))
      found.add("abdm");
  }
  return (["abdm", "aadhaar"] as OtpSystem[]).filter((s) => found.has(s));
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Skip the chooser and start directly in one journey. */
  initialMode?: Exclude<Mode, "choose">;
  /** Which identifier the link journey opens on (default mobile). */
  initialHint?: LoginHint;
  /**
   * Verify this ABHA again instead of choosing one: the wizard opens on the login with it filled
   * in and locked, offers no other journey, and refuses any other ABHA.
   */
  verifyAbha?: { abhaNumber?: string | null; abhaAddress?: string | null };
  /** ABDM has no such ABHA (`verifyAbha` by number only): the caller moves on to unlinking it. */
  onVerifyGone?: () => void;
  /** Prefill for the mobile fields (10 digits, no +91). */
  defaultMobile?: string;
  /** The patient's name as the calling screen holds it, for the consent screen. */
  beneficiaryName?: string;
  onComplete: (result: AbhaWizardResult) => void;
  /** Rendered on the final step below the summary (e.g. a "linking…" state). */
  finishing?: boolean;
  finishLabel?: string;
  /** Rendered on the final step when the caller's own step failed (e.g. the link call). */
  finishError?: React.ReactNode;
  /** Replace the default done-step body + footer (e.g. "open patient / register"). */
  renderDone?: (result: AbhaWizardResult) => {
    body?: React.ReactNode;
    footer?: React.ReactNode;
  };
};

/** ABDM's (or care_abdm_be's) message, exactly as it came: never reworded, no code appended. */
export function relayMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpError) {
    const cause = err.cause as Partial<AbdmRelayError> | undefined;
    if (cause?.message) return cause.message;
    const errors = (err.cause as { errors?: string } | undefined)?.errors;
    if (errors) return errors;
  }
  return fallback;
}

export function relayCode(err: unknown): string | undefined {
  if (err instanceof HttpError) {
    const cause = err.cause as Partial<AbdmRelayError> | undefined;
    return cause?.abdm_code ?? undefined;
  }
  return undefined;
}

/**
 * The answers that mean "this person has no ABHA": ABDM's `ABDM-1114` on a login, and
 * care_abdm_be's `no_accounts` when a mobile carries none. Only these offer creation; any
 * other refusal does not, or the patient could end up with two ABHA numbers.
 */
const NO_ABHA_CODES = new Set(["ABDM-1114", "no_accounts"]);

export function formatAbhaNumber(n?: string | null) {
  if (!n) return "";
  const d = n.replace(/\D/g, "");
  return d.length === 14
    ? `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6, 10)}-${d.slice(10)}`
    : n;
}

const fullName = (p?: AbhaAccountProfile) =>
  p?.name ??
  ([p?.firstName, p?.middleName, p?.lastName].filter(Boolean).join(" ") ||
    undefined);

function ModeCard({
  icon,
  title,
  description,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors",
        "hover:border-primary hover:bg-primary/5 focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none",
      )}
    >
      <div className="bg-primary/10 text-primary rounded-lg p-2">{icon}</div>
      <div className="min-w-0">
        <div className="font-semibold">{title}</div>
        <div className="text-muted-foreground text-sm">{description}</div>
      </div>
    </button>
  );
}

/** The ABHA profile (CRT_ABHA_113, VRFY_ABHA_305): number, address and the details ABDM returned. */
export function AbhaProfileSummary({
  result,
  onShowCard,
}: {
  result: AbhaWizardResult;
  onShowCard?: () => void;
}) {
  const { t } = useTranslation();
  const p = result.profile;
  const facts: [string, string | undefined][] = [
    ["abdm_name", fullName(p)],
    ["abdm_gender", p?.gender],
    ["abdm_dob", p?.dob ?? p?.yearOfBirth],
    ["abdm_mobile_number", p?.mobile ? String(p.mobile) : undefined],
    [
      "abdm_address",
      [p?.address, p?.districtName, p?.stateName].filter(Boolean).join(", ") ||
        undefined,
    ],
  ];
  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950">
        <CheckCircle2 className="size-6 shrink-0 text-emerald-600" />
        <div className="min-w-0">
          <div className="font-semibold">{t("abdm_done_title")}</div>
          <div className="font-mono text-sm tracking-wider">
            {formatAbhaNumber(result.abhaNumber)}
          </div>
          {result.abhaAddress && (
            <div className="text-muted-foreground font-mono text-xs">
              {result.abhaAddress}
            </div>
          )}
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{t(k)}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
      </dl>
      {onShowCard && (
        <Button type="button" variant="outline" size="sm" onClick={onShowCard}>
          <CreditCard /> {t("abdm_view_abha_card")}
        </Button>
      )}
    </div>
  );
}

export default function AbhaWizard({
  open,
  onOpenChange,
  initialMode: initialModeProp,
  initialHint: initialHintProp = "mobile",
  verifyAbha,
  onVerifyGone,
  defaultMobile = "",
  beneficiaryName,
  onComplete,
  finishing,
  finishLabel,
  finishError,
  renderDone,
}: Props) {
  const { t } = useTranslation();
  // The ABHA number wins over the address: an address login cannot change the account's mobile.
  const verifyNumber = verifyAbha?.abhaNumber?.replace(/\D/g, "") ?? "";
  const verifyId = verifyNumber || (verifyAbha?.abhaAddress ?? "");
  const verifying = Boolean(verifyId);
  const initialMode = verifying ? "link" : initialModeProp;
  const initialHint: LoginHint = !verifying
    ? initialHintProp
    : verifyNumber
      ? "abha-number"
      : "abha-address";
  const [mode, setMode] = useState<Mode>(initialMode ?? "choose");
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();
  const [resend, setResend] = useState<ResendState>(NO_RESEND);

  // create journey
  const [createStep, setCreateStep] = useState<CreateStep>("aadhaar");
  const [aadhaar, setAadhaar] = useState("");
  const [consent, setConsent] = useState<string[]>([]);
  /** care_abdm_be: Aadhaar OTP, face, fingerprint, iris or demographic details. */
  const [method, setMethod] = useState<EnrolMethod>("otp");
  const [altBusy, setAltBusy] = useState(false);
  const [demoName, setDemoName] = useState("");
  const [mobile, setMobile] = useState(defaultMobile);
  const [mobileTouched, setMobileTouched] = useState(false);
  const [otp, setOtp] = useState("");
  const [txnId, setTxnId] = useState("");
  const [profile, setProfile] = useState<EnrolByAadhaarResponse>();
  const [addresses, setAddresses] = useState<string[]>([]);
  const [address, setAddress] = useState("");
  const [suffix, setSuffix] = useState("");
  /** ABDM refused the address as taken: NHA's message and two choices (CRT_ABHA_112). */
  const [addressTaken, setAddressTaken] = useState(false);

  // link journey
  const [linkStep, setLinkStep] = useState<LinkStep>("identify");
  const [hint, setHint] = useState<LoginHint>(initialHint);
  const [loginId, setLoginId] = useState("");
  const [loginTouched, setLoginTouched] = useState(false);
  const [otpSystem, setOtpSystem] = useState<OtpSystem>(
    defaultOtpSystem(initialHint),
  );
  const [found, setFound] = useState<MobileSearchAccount[]>([]);
  const [chosenIndex, setChosenIndex] = useState("");
  const [addressInfo, setAddressInfo] = useState<AddressSearchResult>();
  const [accounts, setAccounts] = useState<AbhaAccount[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [result, setResult] = useState<AbhaWizardResult>();
  const [cardOpen, setCardOpen] = useState(false);
  /** The login found no ABHA, so the create journey is the way out. */
  const [noAbha, setNoAbha] = useState(false);
  /** The create journey started from a failed login; the back arrow returns there. */
  const [fromLink, setFromLink] = useState(false);

  useEffect(() => {
    if (!open) return;
    // Nothing from the previous patient survives into the next, typed fields included.
    setMode(initialMode ?? "choose");
    setError(undefined);
    setInfo(undefined);
    setResend(NO_RESEND);
    setCreateStep("aadhaar");
    setLinkStep("identify");
    setHint(initialHint);
    setLoginId(verifyId || (initialHint === "mobile" ? defaultMobile : ""));
    setLoginTouched(false);
    setOtpSystem(defaultOtpSystem(initialHint));
    setAadhaar("");
    setConsent([]);
    setMethod("otp");
    setAltBusy(false);
    setDemoName("");
    setMobile(defaultMobile);
    setMobileTouched(false);
    setOtp("");
    setTxnId("");
    setProfile(undefined);
    setAddresses([]);
    setAddress("");
    setSuffix("");
    setAddressTaken(false);
    setFound([]);
    setChosenIndex("");
    setAddressInfo(undefined);
    setAccounts([]);
    setSelected("");
    setResult(undefined);
    setCardOpen(false);
    setNoAbha(false);
    setFromLink(false);
  }, [open, initialMode, initialHint, defaultMobile, verifyId]);

  const clearError = () => {
    setError(undefined);
    setNoAbha(false);
  };

  const fail = (fallback: string) => (err: unknown) =>
    setError(relayMessage(err, fallback));

  /** The linked ABHA is not on ABDM any more; the server then allows unlinking it without an OTP. */
  const verifyGone = Boolean(verifyNumber) && noAbha;

  /** A login failure can also mean "this person has no ABHA yet". */
  const failLogin = (fallback: string) => (err: unknown) => {
    setError(relayMessage(err, fallback));
    setNoAbha(NO_ABHA_CODES.has(relayCode(err) ?? ""));
  };

  /**
   * Leave the failed login and start the create journey with what the desk already typed.
   * The login transaction is dropped: the create journey opens its own.
   */
  const createFromLink = () => {
    clearError();
    setInfo(undefined);
    setOtp("");
    setTxnId("");
    setAccounts([]);
    setSelected("");
    setFound([]);
    setResend(NO_RESEND);
    if (hint === "aadhaar") setAadhaar(aadhaarDigits(loginId).slice(0, 12));
    if (hint === "mobile") setMobile(loginId.replace(/\D/g, "").slice(0, 10));
    setConsent([]);
    setFromLink(true);
    setCreateStep("aadhaar");
    setMode("create");
  };

  const generic = t("abdm_error_generic");
  const consentBeneficiary =
    method === "demographic" ? demoName || beneficiaryName : beneficiaryName;
  const consentReady = consentComplete(consent);
  const consentBody = consentReady
    ? consentPayload(consent, consentBeneficiary)
    : null;

  // ---- Create -------------------------------------------------------------
  const otpSent = (res: {
    txnId: string;
    message: string;
    resend: ResendState;
  }) => {
    setTxnId(res.txnId);
    setInfo(res.message);
    setResend(res.resend);
    setOtp("");
  };

  const requestOtp = useMutation<
    NonNullable<typeof careApi.requestAadhaarOtp.TResponse>,
    unknown,
    NonNullable<typeof careApi.requestAadhaarOtp.TRequest>
  >({
    mutationFn: mutate(careApi.requestAadhaarOtp, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => {
      otpSent(res);
      setCreateStep("otp");
    },
    onError: fail(generic),
  });

  const resendEnrol = useMutation<
    NonNullable<typeof careApi.resendEnrolOtp.TResponse>,
    unknown,
    NonNullable<typeof careApi.resendEnrolOtp.TRequest>
  >({
    mutationFn: mutate(careApi.resendEnrolOtp, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: otpSent,
    onError: fail(generic),
  });

  const enrol = useMutation<
    NonNullable<typeof careApi.enrolByAadhaar.TResponse>,
    unknown,
    NonNullable<typeof careApi.enrolByAadhaar.TRequest>
  >({
    mutationFn: mutate(careApi.enrolByAadhaar, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => afterAbhaCreated(res),
    onError: fail(generic),
  });

  const finishCreate = (
    res: {
      txnId?: string;
      healthIdNumber?: string;
      preferredAbhaAddress?: string;
    },
    created: EnrolByAadhaarResponse | undefined,
  ) => {
    const r: AbhaWizardResult = {
      // The account id from here on: what linking and the patient form take.
      txnId: res.txnId ?? String(created?.abhaId ?? txnId),
      abhaNumber: res.healthIdNumber || created?.ABHAProfile?.ABHANumber,
      abhaAddress:
        res.preferredAbhaAddress ??
        created?.ABHAProfile?.preferredAbhaAddress ??
        created?.ABHAProfile?.phrAddress?.[0],
      profile: created?.ABHAProfile as AbhaAccountProfile | undefined,
      source: "enrol_aadhaar",
    };
    setResult(r);
    setInfo(undefined);
    setResend(NO_RESEND);
    setCreateStep("done");
    onComplete(r);
  };

  /** The ABHA exists (any method): verify the mobile if ABDM asks, then choose an address. */
  function afterAbhaCreated(res: EnrolByAadhaarResponse) {
    setProfile(res);
    setResend(NO_RESEND);
    setOtp("");
    if (res.addressSuffix) setSuffix(String(res.addressSuffix));
    if (res.completed) {
      // An existing account that ABDM gave no transaction for (demographic, CRT_ABHA_306):
      // nothing more to set up, straight to the profile.
      finishCreate({}, res);
      return;
    }
    const id = res.txnId ?? txnId;
    setTxnId(id);
    // care_abdm_be says whether the communication mobile still needs its own OTP.
    if (res.mobileVerificationRequired) {
      requestMobileOtp.mutate({ txn_id: id, mobile });
    } else {
      suggestions.mutate({ txn_id: id });
    }
  }

  const onAltCreated = (s: BeAbhaSession) => afterAbhaCreated(toEnrolResult(s));
  const onAltError = useCallback((m: string | undefined) => {
    setError(m);
    setNoAbha(false);
  }, []);

  const requestMobileOtp = useMutation<
    NonNullable<typeof careApi.requestMobileOtp.TResponse>,
    unknown,
    NonNullable<typeof careApi.requestMobileOtp.TRequest>
  >({
    mutationFn: mutate(careApi.requestMobileOtp, { silent: true }),
    onSuccess: (res) => {
      otpSent(res);
      setCreateStep("mobile-otp");
    },
    onError: fail(generic),
  });

  const verifyMobileOtp = useMutation<
    NonNullable<typeof careApi.verifyMobileOtp.TResponse>,
    unknown,
    NonNullable<typeof careApi.verifyMobileOtp.TRequest>
  >({
    mutationFn: mutate(careApi.verifyMobileOtp, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => {
      setTxnId(res.txnId);
      setResend(NO_RESEND);
      suggestions.mutate({ txn_id: res.txnId });
    },
    onError: fail(generic),
  });

  const suggestions = useMutation<
    NonNullable<typeof careApi.addressSuggestions.TResponse>,
    unknown,
    NonNullable<typeof careApi.addressSuggestions.TRequest>
  >({
    mutationFn: mutate(careApi.addressSuggestions, { silent: true }),
    onSuccess: (res) => {
      const list = (res.abhaAddressList ?? []).map((a) =>
        a.replace(/@.*$/, ""),
      );
      setAddresses(list);
      setAddress(list[0] ?? "");
      if (res.suffix) setSuffix(res.suffix);
      setInfo(undefined);
      setAddressTaken(false);
      setCreateStep("address");
    },
    onError: fail(generic),
  });

  const claim = useMutation<
    NonNullable<typeof careApi.claimAbhaAddress.TResponse>,
    unknown,
    NonNullable<typeof careApi.claimAbhaAddress.TRequest>
  >({
    mutationFn: mutate(careApi.claimAbhaAddress, { silent: true }),
    onMutate: () => {
      clearError();
      setAddressTaken(false);
    },
    onSuccess: (res) => finishCreate(res, profile),
    onError: (err) => {
      const message = relayMessage(err, generic);
      // ABDM refuses an address in use; NHA's case then wants its own message and two choices.
      if (/exist|already|taken|not available/i.test(message)) {
        setAddressTaken(true);
        return;
      }
      setError(message);
    },
  });

  const skipAddress = useMutation<
    NonNullable<typeof careApi.skipAbhaAddress.TResponse>,
    unknown,
    NonNullable<typeof careApi.skipAbhaAddress.TRequest>
  >({
    mutationFn: mutate(careApi.skipAbhaAddress, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => finishCreate(res, profile),
    onError: fail(generic),
  });

  // ---- Link: verify an existing ABHA --------------------------------------
  const finishLogin = (res: LoginCompleted, fallbackName?: string) => {
    if (verifying) {
      const same = verifyNumber
        ? res.ABHANumber?.replace(/\D/g, "") === verifyNumber
        : res.preferredAbhaAddress?.toLowerCase() === verifyId.toLowerCase();
      if (!same) {
        setResend(NO_RESEND);
        setOtp("");
        setLinkStep("identify");
        setError(t("abdm_verify_other_abha"));
        return;
      }
    }
    const r: AbhaWizardResult = {
      txnId: res.txnId,
      abhaNumber: res.ABHANumber,
      abhaAddress: res.preferredAbhaAddress,
      profile: {
        ...res.profile,
        name: res.profile?.name ?? res.name ?? fallbackName,
        mobile:
          res.profile?.mobile ?? (hint === "mobile" ? loginId : undefined),
      },
      source: SOURCE_BY_HINT[hint],
      existingPatient: res.existingPatient,
    };
    setResult(r);
    setResend(NO_RESEND);
    setLinkStep("done");
    onComplete(r);
  };

  const loginOtp = useMutation<
    NonNullable<typeof careApi.loginRequestOtp.TResponse>,
    unknown,
    NonNullable<typeof careApi.loginRequestOtp.TRequest>
  >({
    mutationFn: mutate(careApi.loginRequestOtp, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => {
      otpSent(res);
      setLinkStep("otp");
    },
    onError: (err) => {
      failLogin(generic)(err);
      if (verifyNumber && relayCode(err) === "ABDM-1114") onVerifyGone?.();
    },
  });

  const resendLogin = useMutation<
    NonNullable<typeof careApi.resendLoginOtp.TResponse>,
    unknown,
    NonNullable<typeof careApi.resendLoginOtp.TRequest>
  >({
    mutationFn: mutate(careApi.resendLoginOtp, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: otpSent,
    onError: fail(generic),
  });

  const searchMobile = useMutation<
    NonNullable<typeof careApi.searchMobile.TResponse>,
    unknown,
    NonNullable<typeof careApi.searchMobile.TRequest>
  >({
    mutationFn: mutate(careApi.searchMobile, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => {
      setTxnId(res.txnId);
      setFound(res.accounts);
      setChosenIndex(res.accounts.length === 1 ? res.accounts[0].index : "");
      setLinkStep("search-results");
    },
    onError: failLogin(generic),
  });

  const searchOtp = useMutation<
    NonNullable<typeof careApi.searchRequestOtp.TResponse>,
    unknown,
    NonNullable<typeof careApi.searchRequestOtp.TRequest>
  >({
    mutationFn: mutate(careApi.searchRequestOtp, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => {
      otpSent(res);
      setLinkStep("otp");
    },
    onError: failLogin(generic),
  });

  const searchAddress = useMutation<
    NonNullable<typeof careApi.searchAbhaAddress.TResponse>,
    unknown,
    NonNullable<typeof careApi.searchAbhaAddress.TRequest>
  >({
    mutationFn: mutate(careApi.searchAbhaAddress, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => {
      setAddressInfo(res);
      const systems = addressOtpSystems(res.authMethods);
      setOtpSystem(systems[0] ?? "abdm");
      if (systems.length === 0) {
        setError(t("abdm_address_no_otp_method"));
        return;
      }
      setLinkStep("methods");
    },
    onError: failLogin(generic),
  });

  const loginVerify = useMutation<
    NonNullable<typeof careApi.loginVerifyOtp.TResponse>,
    unknown,
    NonNullable<typeof careApi.loginVerifyOtp.TRequest>
  >({
    mutationFn: mutate(careApi.loginVerifyOtp, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => {
      setTxnId(res.txnId);
      setInfo(undefined);
      if (res.completed) {
        const chosen = found.find((a) => a.index === chosenIndex);
        finishLogin(res, chosen?.name);
        return;
      }
      const list = res.accounts ?? [];
      setAccounts(list);
      if (list.length === 0) {
        setError(t("abdm_no_accounts"));
        setNoAbha(true);
        return;
      }
      setSelected(list[0].ABHANumber);
      if (list.length === 1) {
        loginSelect.mutate({
          txn_id: res.txnId,
          abha_number: list[0].ABHANumber,
        });
      } else {
        setLinkStep("accounts");
      }
    },
    onError: failLogin(generic),
  });

  const loginSelect = useMutation<
    NonNullable<typeof careApi.loginSelectAccount.TResponse>,
    unknown,
    NonNullable<typeof careApi.loginSelectAccount.TRequest>
  >({
    mutationFn: mutate(careApi.loginSelectAccount, { silent: true }),
    onMutate: () => clearError(),
    onSuccess: (res) => {
      const acc = accounts.find((a) => a.ABHANumber === res.ABHANumber);
      finishLogin(res, acc?.name);
    },
    onError: failLogin(generic),
  });

  // Per-identifier input rules. care_abdm_be validates again; a refused value sends nothing.
  const loginIdDigits = loginId.replace(/\D/g, "");
  const mobileLoginValid = /^[6-9]\d{9}$/.test(loginId);
  const loginIdValid =
    hint === "mobile"
      ? mobileLoginValid
      : hint === "abha-number"
        ? loginIdDigits.length === 14
        : hint === "aadhaar"
          ? aadhaarValid(loginId)
          : /^[a-z0-9._]{3,}(@[a-z]+)?$/i.test(loginId.trim());

  /** The identify step's primary action: search first for a mobile or an address, else send the OTP. */
  const identify = () => {
    setLoginTouched(true);
    if (!loginIdValid) return;
    if (hint === "mobile") return searchMobile.mutate({ mobile: loginId });
    if (hint === "abha-address")
      return searchAddress.mutate({ abha_address: loginId.trim() });
    loginOtp.mutate({
      hint,
      login_id: hint === "aadhaar" ? aadhaarDigits(loginId) : loginId,
      otp_system: hint === "aadhaar" ? "aadhaar" : otpSystem,
    });
  };

  const sendAddressOtp = () =>
    loginOtp.mutate({
      hint: "abha-address",
      login_id: loginId.trim(),
      otp_system: otpSystem,
    });

  const busy =
    altBusy ||
    requestOtp.isPending ||
    resendEnrol.isPending ||
    enrol.isPending ||
    requestMobileOtp.isPending ||
    verifyMobileOtp.isPending ||
    suggestions.isPending ||
    claim.isPending ||
    skipAddress.isPending ||
    loginOtp.isPending ||
    resendLogin.isPending ||
    searchMobile.isPending ||
    searchOtp.isPending ||
    searchAddress.isPending ||
    loginVerify.isPending ||
    loginSelect.isPending;

  const done =
    (mode === "create" && createStep === "done") ||
    (mode === "link" && linkStep === "done");
  const customDone =
    done && result && renderDone ? renderDone(result) : undefined;

  const title =
    mode === "create"
      ? t("abdm_create_abha")
      : verifying
        ? t("abdm_verify_abha_again")
        : mode === "link"
          ? t("abdm_link_abha")
          : t("abdm_abha");
  const description =
    mode === "choose"
      ? t("abdm_choose_hint")
      : mode === "create"
        ? t(`abdm_step_${createStep}`)
        : verifying && linkStep === "identify"
          ? t("abdm_verify_abha_again_help")
          : verifying && linkStep === "done"
            ? t("abdm_verify_abha_again_done")
            : t(`abdm_link_step_${linkStep}`);

  const canGoBack =
    !done &&
    !busy &&
    ((mode !== "choose" && !initialMode) ||
      (mode === "create" && (createStep !== "aadhaar" || fromLink)) ||
      (mode === "link" && linkStep !== "identify"));

  const goBack = () => {
    clearError();
    setInfo(undefined);
    setOtp("");
    setResend(NO_RESEND);
    if (mode === "create") {
      if (createStep === "aadhaar" && fromLink) {
        setFromLink(false);
        setLinkStep("identify");
        return setMode("link");
      }
      if (createStep === "aadhaar") return setMode("choose");
      return setCreateStep("aadhaar");
    }
    if (mode === "link") {
      if (linkStep === "identify") return setMode("choose");
      if (linkStep === "otp" && hint === "mobile" && found.length)
        return setLinkStep("search-results");
      if (linkStep === "otp" && hint === "abha-address" && addressInfo)
        return setLinkStep("methods");
      return setLinkStep("identify");
    }
  };

  const mobileValid = /^[6-9]\d{9}$/.test(mobile);
  const aadhaarOk = aadhaarValid(aadhaar);

  const setLoginIdFor = (h: LoginHint, raw: string) => {
    if (h === "abha-address") {
      setLoginId(raw.replace(/[^a-zA-Z0-9._@]/g, "").toLowerCase());
      return;
    }
    if (h === "aadhaar") return setLoginId(raw);
    // A mobile keeps what was typed, so a letter or a short number shows NHA's message (VRFY_ABHA_301).
    if (h === "mobile") return setLoginId(raw.replace(/\s/g, "").slice(0, 13));
    setLoginId(raw.replace(/\D/g, "").slice(0, 14));
  };

  const changeHint = (h: LoginHint) => {
    setHint(h);
    setLoginId(h === "mobile" ? defaultMobile : "");
    setLoginTouched(false);
    setOtpSystem(defaultOtpSystem(h));
    setFound([]);
    setAddressInfo(undefined);
    clearError();
  };

  const loginIdDisplay =
    hint === "abha-number" ? formatAbhaNumber(loginId) || loginId : loginId;

  // Where the OTP went: ABDM's own message carries the masked mobile, shown above as `info`.
  const otpDestination =
    hint === "mobile"
      ? t("abdm_find_otp_sent")
      : otpSystem === "aadhaar" || hint === "aadhaar"
        ? t("abdm_login_otp_aadhaar_mobile")
        : t("abdm_login_otp_abha_mobile");

  const resendLoginNow = () =>
    resendLogin.mutate({
      txn_id: txnId,
      aadhaar: hint === "aadhaar" ? aadhaarDigits(loginId) : undefined,
    });

  const existingAddress =
    profile?.ABHAProfile?.preferredAbhaAddress ??
    profile?.ABHAProfile?.phrAddress?.[0];
  const addressSuffix = suffix || "@sbx";

  const resendTimer = (onResend: () => void) => (
    <div className="flex justify-center">
      <ResendTimer
        resetKey={txnId}
        disabled={busy}
        limit={RESEND_LIMIT}
        used={resend.count}
        availableAt={resend.availableAt}
        onResend={onResend}
      />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            {canGoBack && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={goBack}
                aria-label={t("abdm_back")}
              >
                <ChevronLeft />
              </Button>
            )}
            <DialogTitle>{title}</DialogTitle>
          </div>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertTitle>{t("abdm_error")}</AlertTitle>
            <AlertDescription>
              {error}
              {verifyGone && <p>{t("abdm_verify_abha_gone")}</p>}
            </AlertDescription>
            {mode === "link" && noAbha && !verifying && !busy && (
              <AlertAction>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={createFromLink}
                >
                  <Fingerprint />
                  {t("abdm_create_abha_instead")}
                </Button>
              </AlertAction>
            )}
          </Alert>
        )}
        {info && !error && !done && (
          <Alert variant="info">
            <AlertDescription>{info}</AlertDescription>
          </Alert>
        )}

        {mode === "choose" && (
          <div className="grid gap-2">
            <ModeCard
              icon={<Fingerprint className="size-5" />}
              title={t("abdm_create_abha")}
              description={t("abdm_create_abha_hint")}
              onClick={() => setMode("create")}
            />
            <ModeCard
              icon={<Smartphone className="size-5" />}
              title={t("abdm_link_abha")}
              description={t("abdm_link_abha_hint")}
              onClick={() => setMode("link")}
            />
          </div>
        )}

        {/* ---------------- create ---------------- */}
        {mode === "create" && createStep === "aadhaar" && (
          <div className="grid gap-4">
            <EnrolMethodPicker
              value={method}
              onChange={(m) => {
                clearError();
                setMethod(m);
              }}
              disabled={busy}
            />
            <AbhaConsent
              ticked={consent}
              onChange={setConsent}
              beneficiaryName={consentBeneficiary}
              disabled={busy}
            />
            <AadhaarField
              value={aadhaar}
              onChange={setAadhaar}
              disabled={busy}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="abdm-mobile">{t("abdm_mobile_number")}</Label>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground font-mono text-sm">
                  +91
                </span>
                <Input
                  id="abdm-mobile"
                  inputMode="numeric"
                  maxLength={10}
                  className="font-mono tracking-wider"
                  value={mobile}
                  aria-invalid={(mobileTouched && !mobileValid) || undefined}
                  onBlur={() => setMobileTouched(true)}
                  onChange={(e) =>
                    setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))
                  }
                />
              </div>
              {mobileTouched && !mobileValid ? (
                <p className="text-destructive text-xs" role="alert">
                  {t("abdm_mobile_not_valid")}
                </p>
              ) : (
                <p className="text-muted-foreground text-xs">
                  {t("abdm_mobile_hint")}
                </p>
              )}
            </div>
            {method !== "otp" && (
              <AltEnrolPanel
                method={method}
                aadhaar={aadhaarDigits(aadhaar)}
                mobile={mobile}
                consent={consentBody}
                ready={aadhaarOk && mobileValid && consentReady}
                onCreated={onAltCreated}
                onError={onAltError}
                onBusy={setAltBusy}
                onNameChange={setDemoName}
              />
            )}
          </div>
        )}

        {mode === "create" &&
          (createStep === "otp" || createStep === "mobile-otp") && (
            <div className="grid gap-3">
              <Label className="justify-center">
                {createStep === "otp"
                  ? t("abdm_aadhaar_otp")
                  : t("abdm_mobile_otp", { mobile })}
              </Label>
              <OtpField
                value={otp}
                onChange={setOtp}
                autoFocus
                onEnter={() =>
                  createStep === "otp"
                    ? enrol.mutate({ txn_id: txnId, otp, mobile })
                    : verifyMobileOtp.mutate({ txn_id: txnId, otp })
                }
              />
              {resendTimer(() =>
                resendEnrol.mutate({
                  txn_id: txnId,
                  aadhaar:
                    createStep === "otp" ? aadhaarDigits(aadhaar) : undefined,
                }),
              )}
            </div>
          )}

        {mode === "create" && createStep === "address" && (
          <div className="grid gap-4">
            {profile?.ABHAProfile?.ABHANumber && (
              <div className="bg-muted/50 flex items-center gap-3 rounded-lg border p-3">
                <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
                <div className="min-w-0 text-sm">
                  <div className="text-muted-foreground text-xs">
                    {profile.isNew === false
                      ? t("abdm_abha_existing_account")
                      : t("abdm_abha_number")}
                  </div>
                  <div className="font-mono font-semibold tracking-wider">
                    {formatAbhaNumber(profile.ABHAProfile.ABHANumber)}
                  </div>
                  {fullName(profile.ABHAProfile as AbhaAccountProfile) && (
                    <div className="text-muted-foreground truncate">
                      {fullName(profile.ABHAProfile as AbhaAccountProfile)}
                    </div>
                  )}
                  {existingAddress && (
                    <div className="text-muted-foreground font-mono text-xs">
                      {existingAddress}
                    </div>
                  )}
                </div>
              </div>
            )}
            {addressTaken && (
              <Alert variant="destructive">
                <AlertTitle>{t("abdm_abha_address_exists")}</AlertTitle>
                <AlertDescription>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {existingAddress && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => skipAddress.mutate({ txn_id: txnId })}
                      >
                        {t("abdm_address_proceed_existing", {
                          address: existingAddress,
                        })}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setAddressTaken(false);
                        setAddress("");
                      }}
                    >
                      {t("abdm_address_create_new")}
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}
            {addresses.length > 0 && (
              <div className="grid gap-1.5">
                <Label>{t("abdm_address_suggestions")}</Label>
                <div className="flex flex-wrap gap-1.5">
                  {addresses.slice(0, 6).map((a) => (
                    <Button
                      key={a}
                      type="button"
                      size="xs"
                      variant={a === address ? "secondary" : "outline"}
                      className="font-mono"
                      onClick={() => {
                        setAddress(a);
                        setAddressTaken(false);
                      }}
                    >
                      {a}
                      {addressSuffix}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <AbhaAddressField
              value={address}
              onChange={(v) => {
                setAddress(v);
                setAddressTaken(false);
              }}
              suffix={addressSuffix}
              autoFocus
              disabled={busy}
            />
            {profile?.isNew === false && existingAddress && !addressTaken && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => skipAddress.mutate({ txn_id: txnId })}
              >
                {t("abdm_address_proceed_existing", {
                  address: existingAddress,
                })}
              </Button>
            )}
          </div>
        )}

        {/* ---------------- link ---------------- */}
        {mode === "link" && linkStep === "identify" && (
          <div className="grid gap-4">
            {!verifying && (
              <div
                role="tablist"
                aria-label={t("abdm_link_identify_with")}
                className="bg-muted grid grid-cols-4 gap-1 rounded-lg p-1"
              >
                {LOGIN_HINTS.map((h) => {
                  const Icon =
                    h === "mobile"
                      ? Smartphone
                      : h === "abha-number"
                        ? CreditCard
                        : h === "abha-address"
                          ? AtSign
                          : Fingerprint;
                  return (
                    <button
                      key={h}
                      type="button"
                      role="tab"
                      aria-selected={hint === h}
                      onClick={() => changeHint(h)}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-md px-1 py-1.5 text-xs transition-colors",
                        hint === h
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4" />
                      <span className="truncate">{t(`abdm_hint_${h}`)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {hint === "aadhaar" ? (
              <AadhaarField
                id="abdm-login-id"
                label={t("abdm_hint_aadhaar_label")}
                value={loginId}
                onChange={(v) => setLoginIdFor("aadhaar", v)}
                onEnter={identify}
                autoFocus
              />
            ) : (
              <div className="grid gap-1.5">
                <Label htmlFor="abdm-login-id">
                  {t(`abdm_hint_${hint}_label`)}
                </Label>
                <div className="flex items-center gap-2">
                  {hint === "mobile" && (
                    <span className="text-muted-foreground font-mono text-sm">
                      +91
                    </span>
                  )}
                  <Input
                    id="abdm-login-id"
                    key={hint}
                    inputMode={hint === "abha-address" ? "email" : "numeric"}
                    autoComplete="off"
                    autoFocus={!verifying}
                    readOnly={verifying}
                    maxLength={
                      hint === "mobile" ? 13 : hint === "abha-number" ? 17 : 64
                    }
                    placeholder={
                      hint === "abha-number"
                        ? "91-0000-0000-0000"
                        : hint === "abha-address"
                          ? `name${addressSuffix}`
                          : undefined
                    }
                    className={cn(
                      "font-mono",
                      hint !== "abha-address" && "tracking-wider",
                    )}
                    aria-invalid={(loginTouched && !loginIdValid) || undefined}
                    value={loginIdDisplay}
                    onBlur={() => loginId && setLoginTouched(true)}
                    onChange={(e) => setLoginIdFor(hint, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") identify();
                    }}
                  />
                </div>
                {hint === "mobile" && loginTouched && !mobileLoginValid ? (
                  <p className="text-destructive text-xs" role="alert">
                    {t("abdm_mobile_not_valid")}
                  </p>
                ) : (
                  <p className="text-muted-foreground text-xs">
                    {!verifying && t(`abdm_hint_${hint}_help`)}
                  </p>
                )}
              </div>
            )}

            {hint === "abha-number" && (
              <OtpSystemChoice
                systems={["abdm", "aadhaar"]}
                value={otpSystem}
                onChange={setOtpSystem}
              />
            )}
          </div>
        )}

        {mode === "link" && linkStep === "search-results" && (
          <div className="grid gap-2" role="radiogroup">
            {found.map((a) => (
              <button
                key={a.index}
                type="button"
                role="radio"
                aria-checked={chosenIndex === a.index}
                onClick={() => setChosenIndex(a.index)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors",
                  chosenIndex === a.index
                    ? "border-primary bg-primary/5"
                    : "hover:bg-muted/50",
                )}
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold">{a.name ?? "—"}</div>
                  <div className="text-muted-foreground font-mono text-xs tracking-wider">
                    {a.abhaNumber}
                  </div>
                  {a.abhaAddress && (
                    <div className="text-muted-foreground font-mono text-xs">
                      {a.abhaAddress}
                    </div>
                  )}
                  {a.gender && (
                    <div className="text-muted-foreground text-xs">
                      {a.gender}
                    </div>
                  )}
                </div>
                {chosenIndex === a.index && (
                  <CheckCircle2 className="text-primary size-5 shrink-0" />
                )}
              </button>
            ))}
          </div>
        )}

        {mode === "link" && linkStep === "methods" && addressInfo && (
          <div className="grid gap-3">
            <div className="rounded-lg border p-3 text-sm">
              <div className="font-mono">{addressInfo.abhaAddress}</div>
              {addressInfo.name && (
                <div className="text-muted-foreground">{addressInfo.name}</div>
              )}
            </div>
            <OtpSystemChoice
              systems={addressOtpSystems(addressInfo.authMethods)}
              value={otpSystem}
              onChange={setOtpSystem}
            />
          </div>
        )}

        {mode === "link" && linkStep === "otp" && (
          <div className="grid gap-3">
            <Label className="justify-center">{otpDestination}</Label>
            <OtpField
              value={otp}
              onChange={setOtp}
              autoFocus
              onEnter={() => loginVerify.mutate({ txn_id: txnId, otp })}
            />
            {resendTimer(resendLoginNow)}
          </div>
        )}

        {mode === "link" && linkStep === "accounts" && (
          <div className="grid gap-2">
            {accounts.map((a) => (
              <button
                key={a.ABHANumber}
                type="button"
                onClick={() => setSelected(a.ABHANumber)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors",
                  selected === a.ABHANumber
                    ? "border-primary bg-primary/5"
                    : "hover:bg-muted/50",
                )}
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold">{a.name ?? "—"}</div>
                  <div className="text-muted-foreground font-mono text-xs tracking-wider">
                    {formatAbhaNumber(a.ABHANumber)}
                  </div>
                  {a.preferredAbhaAddress && (
                    <div className="text-muted-foreground font-mono text-xs">
                      {a.preferredAbhaAddress}
                    </div>
                  )}
                </div>
                {selected === a.ABHANumber && (
                  <CheckCircle2 className="text-primary size-5 shrink-0" />
                )}
              </button>
            ))}
          </div>
        )}

        {/* ---------------- done ---------------- */}
        {done && result && (
          <div className="grid gap-3">
            <AbhaProfileSummary
              result={result}
              onShowCard={() => setCardOpen(true)}
            />
            {finishing && (
              <p className="text-muted-foreground text-center text-xs">
                {finishLabel ?? t("abdm_linking")}
              </p>
            )}
            {finishError &&
              (typeof finishError === "string" ? (
                <p className="text-destructive text-center text-sm">
                  {finishError}
                </p>
              ) : (
                finishError
              ))}
            {customDone?.body}
          </div>
        )}

        <DialogFooter>
          {mode === "create" &&
            createStep === "aadhaar" &&
            method === "otp" && (
              <Button
                type="button"
                disabled={busy || !aadhaarOk || !mobileValid || !consentReady}
                onClick={() =>
                  consentBody &&
                  requestOtp.mutate({
                    aadhaar_number: aadhaarDigits(aadhaar),
                    consent: consentBody,
                  })
                }
              >
                {t("abdm_send_otp")}
              </Button>
            )}
          {mode === "create" && createStep === "otp" && (
            <Button
              type="button"
              disabled={busy || otp.length !== 6}
              onClick={() => enrol.mutate({ txn_id: txnId, otp, mobile })}
            >
              {t("abdm_verify")}
            </Button>
          )}
          {mode === "create" && createStep === "mobile-otp" && (
            <Button
              type="button"
              disabled={busy || otp.length !== 6}
              onClick={() => verifyMobileOtp.mutate({ txn_id: txnId, otp })}
            >
              {t("abdm_verify")}
            </Button>
          )}
          {mode === "create" && createStep === "address" && (
            <Button
              type="button"
              disabled={busy || !addressValid(address, addressSuffix)}
              onClick={() =>
                claim.mutate({ txn_id: txnId, abha_address: address })
              }
            >
              {t("abdm_claim_address")}
            </Button>
          )}
          {mode === "link" && linkStep === "identify" && (
            <Button type="button" disabled={busy} onClick={identify}>
              {hint === "mobile"
                ? t("abdm_search")
                : hint === "abha-address"
                  ? t("abdm_continue")
                  : t("abdm_send_otp")}
            </Button>
          )}
          {mode === "link" && linkStep === "search-results" && (
            <Button
              type="button"
              disabled={busy || !chosenIndex}
              onClick={() =>
                searchOtp.mutate({
                  txn_id: txnId,
                  index: chosenIndex,
                  method: "mobile_otp",
                })
              }
            >
              {t("abdm_send_otp")}
            </Button>
          )}
          {mode === "link" && linkStep === "methods" && (
            <Button type="button" disabled={busy} onClick={sendAddressOtp}>
              {t("abdm_send_otp")}
            </Button>
          )}
          {mode === "link" && linkStep === "otp" && (
            <Button
              type="button"
              disabled={busy || otp.length !== 6}
              onClick={() => loginVerify.mutate({ txn_id: txnId, otp })}
            >
              {t("abdm_verify")}
            </Button>
          )}
          {mode === "link" && linkStep === "accounts" && (
            <Button
              type="button"
              disabled={busy || !selected}
              onClick={() =>
                loginSelect.mutate({ txn_id: txnId, abha_number: selected })
              }
            >
              {t("abdm_use_account")}
            </Button>
          )}
          {done &&
            (customDone?.footer ?? (
              <Button
                type="button"
                disabled={finishing}
                onClick={() => onOpenChange(false)}
              >
                {t("abdm_close")}
              </Button>
            ))}
        </DialogFooter>
      </DialogContent>
      {cardOpen && result && (
        <AbhaCardDialog
          abhaId={result.txnId}
          kycVerified={
            result.source === "enrol_aadhaar"
              ? true
              : (result.profile?.kycVerified as boolean | undefined)
          }
          open
          onOpenChange={(o) => !o && setCardOpen(false)}
        />
      )}
    </Dialog>
  );
}

function OtpSystemChoice({
  systems,
  value,
  onChange,
}: {
  systems: OtpSystem[];
  value: OtpSystem;
  onChange: (s: OtpSystem) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-1.5">
      <Label>{t("abdm_otp_send_to")}</Label>
      <div className={cn("grid gap-2", systems.length > 1 && "grid-cols-2")}>
        {systems.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onChange(s)}
            className={cn(
              "rounded-lg border p-2.5 text-left text-sm transition-colors",
              value === s ? "border-primary bg-primary/5" : "hover:bg-muted/50",
            )}
          >
            <div className="font-medium">{t(`abdm_otp_system_${s}`)}</div>
            <div className="text-muted-foreground text-xs">
              {t(`abdm_otp_system_${s}_hint`)}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
