import { relayMessage } from "@/components/abdm/abha-wizard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useTranslation } from "@/hooks/use-translation";
import {
  type AbhaConsentPayload,
  type BeAbhaSession,
  abhaMethodRoutes,
} from "@/lib/api/identity";
import { mutate, query, retryNetworkOnly } from "@/lib/request";
import { type Modality, RdServiceError, capturePid } from "@/lib/rd-service";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Eye, Fingerprint, ScanFace, UserPen } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";

/**
 * Ways to create an ABHA besides the Aadhaar OTP (care_abdm_be M1):
 *  - face: the person scans a QR in the ABHA app, which checks their face with UIDAI;
 *  - fingerprint / iris: a UIDAI-registered device on this computer (lib/rd-service.ts);
 *  - demographic: name, date of birth, gender and address exactly as on the Aadhaar card.
 * The Aadhaar number, mobile and consent come from the wizard's shared fields. Each ends with
 * the ABHA created, and the wizard carries on (mobile OTP if needed, then the address).
 */
export type EnrolMethod =
  "otp" | "face" | "fingerprint" | "iris" | "demographic";

export const ENROL_METHODS: {
  key: EnrolMethod;
  icon: typeof Fingerprint;
}[] = [
  { key: "otp", icon: UserPen },
  { key: "face", icon: ScanFace },
  { key: "fingerprint", icon: Fingerprint },
  { key: "iris", icon: Eye },
  { key: "demographic", icon: UserPen },
];

export function EnrolMethodPicker({
  value,
  onChange,
  disabled,
}: {
  value: EnrolMethod;
  onChange: (m: EnrolMethod) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-1.5">
      <Label>{t("abdm_verify_with")}</Label>
      <div className="bg-muted flex flex-wrap gap-1 rounded-lg p-1">
        {ENROL_METHODS.map(({ key }) => (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => onChange(key)}
            className={cn(
              "flex-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition",
              value === key
                ? "bg-background shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`abdm_enrol_method_${key}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

type Shared = {
  aadhaar: string;
  mobile: string;
  /** NHA's consent screen, complete; null until every clause is in. */
  consent: AbhaConsentPayload | null;
  /** The shared fields are valid. */
  ready: boolean;
  onCreated: (s: BeAbhaSession) => void;
  onError: (message: string | undefined) => void;
  onBusy: (busy: boolean) => void;
  /** Demographic: the name typed, which the consent screen names as the beneficiary. */
  onNameChange?: (name: string) => void;
};

export default function AltEnrolPanel({
  method,
  ...shared
}: Shared & { method: Exclude<EnrolMethod, "otp"> }) {
  if (method === "face") return <FaceEnrol {...shared} />;
  if (method === "demographic") return <DemographicEnrol {...shared} />;
  return <BiometricEnrol modality={method} {...shared} />;
}

type Text = string | null | undefined;
const faceVerified = (status: Text, step: Text) =>
  step === "face_verified" || /verified|success/i.test(status ?? "");
const faceFailed = (status: Text) =>
  /fail|reject|denied|expired/i.test(status ?? "");

function FaceEnrol({
  aadhaar,
  mobile,
  consent,
  ready,
  onCreated,
  onError,
  onBusy,
}: Shared) {
  const { t } = useTranslation();
  const generic = t("abdm_error_generic");
  const [session, setSession] = useState<BeAbhaSession>();

  const init = useMutation({
    mutationFn: mutate(abhaMethodRoutes.enrolFaceInit, { silent: true }),
    onMutate: () => onError(undefined),
    onSuccess: setSession,
    onError: (e) => onError(relayMessage(e, generic)),
  });
  const complete = useMutation({
    mutationFn: mutate(abhaMethodRoutes.enrolFaceComplete, { silent: true }),
    onSuccess: onCreated,
    onError: (e) => onError(relayMessage(e, generic)),
  });

  // Completed once per session: retrying a refused completion on every render was an endless loop.
  const completedFor = useRef<string | undefined>(undefined);
  const status = useQuery<BeAbhaSession>({
    queryKey: ["abdm", "enrol-face", session?.id],
    queryFn: query(abhaMethodRoutes.enrolFaceStatus, {
      pathParams: { session: session?.id ?? "" },
      silent: true,
    }),
    enabled: !!session,
    // Until the face check ends, for at most ~10 minutes if the person walks away.
    refetchInterval: (q) =>
      faceVerified(q.state.data?.face_status, q.state.data?.step) ||
      faceFailed(q.state.data?.face_status) ||
      q.state.dataUpdateCount > 200
        ? false
        : 3000,
    retry: false,
  });

  const s = status.data ?? session;
  const verified = faceVerified(s?.face_status, s?.step);
  const failed = faceFailed(s?.face_status);

  const { mutate: completeEnrol } = complete;
  useEffect(() => {
    if (!verified || !session || completedFor.current === session.id) return;
    completedFor.current = session.id;
    completeEnrol({ session: session.id, aadhaar, mobile });
  }, [verified, session, completeEnrol, aadhaar, mobile]);

  useEffect(() => {
    if (failed) onError(t("abdm_face_failed"));
  }, [failed, onError, t]);

  useEffect(
    () => onBusy(init.isPending || complete.isPending),
    [init.isPending, complete.isPending, onBusy],
  );

  if (!session || failed) {
    return (
      <Button
        type="button"
        className="w-full"
        disabled={!ready || init.isPending}
        onClick={() => {
          setSession(undefined);
          if (consent) init.mutate({ consent });
        }}
      >
        <ScanFace /> {t(failed ? "abdm_face_retry" : "abdm_face_start")}
      </Button>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border p-4 text-center">
      {s?.qr_url && <QRCodeSVG value={s.qr_url} size={180} />}
      <p className="text-muted-foreground text-sm">
        {t("abdm_face_scan_hint")}
      </p>
      <div className="text-muted-foreground flex items-center gap-2 text-xs">
        <Spinner className="size-3" />
        {complete.isPending ? t("abdm_creating_abha") : t("abdm_face_waiting")}
      </div>
    </div>
  );
}

function BiometricEnrol({
  modality,
  aadhaar,
  mobile,
  consent,
  ready,
  onCreated,
  onError,
  onBusy,
}: Shared & { modality: Modality }) {
  const { t } = useTranslation();
  const generic = t("abdm_error_generic");
  const [capturing, setCapturing] = useState(false);
  const enrol = useMutation({
    mutationFn: mutate(abhaMethodRoutes.enrolBiometric, { silent: true }),
    onSuccess: onCreated,
    onError: (e) => onError(relayMessage(e, generic)),
  });
  useEffect(
    () => onBusy(capturing || enrol.isPending),
    [capturing, enrol.isPending, onBusy],
  );

  const run = async () => {
    onError(undefined);
    setCapturing(true);
    try {
      const pid = await capturePid(modality);
      if (consent) enrol.mutate({ aadhaar, consent, modality, pid, mobile });
    } catch (e) {
      onError(e instanceof RdServiceError ? e.message : generic);
    } finally {
      setCapturing(false);
    }
  };

  const Icon = modality === "iris" ? Eye : Fingerprint;
  return (
    <div className="grid gap-2">
      <p className="text-muted-foreground text-xs">
        {t(`abdm_${modality}_hint`)}
      </p>
      <Button
        type="button"
        className="w-full"
        disabled={!ready || capturing || enrol.isPending}
        onClick={run}
      >
        {capturing || enrol.isPending ? <Spinner /> : <Icon />}
        {capturing
          ? t("abdm_capturing")
          : enrol.isPending
            ? t("abdm_creating_abha")
            : t(`abdm_capture_${modality}`)}
      </Button>
    </div>
  );
}

type Lgd = { code: string; name: string };

/** HFR's LGD masters come back in a few shapes; take code and name from whichever keys exist. */
function lgdRows(data: unknown): Lgd[] {
  const list = Array.isArray(data)
    ? data
    : Array.isArray((data as { results?: unknown })?.results)
      ? (data as { results: unknown[] }).results
      : [];
  return list
    .map((r) => {
      const row = r as Record<string, unknown>;
      const code =
        row.code ?? row.stateCode ?? row.districtCode ?? row.lgdCode ?? row.id;
      const name = row.name ?? row.stateName ?? row.districtName ?? row.value;
      return code != null && name != null
        ? { code: String(code), name: String(name) }
        : null;
    })
    .filter((x): x is Lgd => x !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

const selectClass =
  "border-input bg-background h-9 w-full rounded-md border px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function DemographicEnrol({
  aadhaar,
  mobile,
  consent,
  ready,
  onCreated,
  onError,
  onBusy,
  onNameChange,
}: Shared) {
  const { t } = useTranslation();
  const generic = t("abdm_error_generic");
  const [name, setName] = useState("");
  useEffect(() => onNameChange?.(name), [name, onNameChange]);
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [state, setState] = useState("");
  const [district, setDistrict] = useState("");
  const [pincode, setPincode] = useState("");
  const [address, setAddress] = useState("");

  const states = useQuery({
    retry: retryNetworkOnly,
    queryKey: ["abdm", "lgd", "states"],
    queryFn: query(abhaMethodRoutes.lgdStates, { silent: true }),
    staleTime: Infinity,
  });
  const districts = useQuery({
    retry: retryNetworkOnly,
    queryKey: ["abdm", "lgd", "districts", state],
    queryFn: query(abhaMethodRoutes.lgdDistricts, {
      pathParams: { stateCode: state },
      silent: true,
    }),
    enabled: !!state,
    staleTime: Infinity,
  });

  const enrol = useMutation({
    mutationFn: mutate(abhaMethodRoutes.enrolDemographic, { silent: true }),
    onMutate: () => onError(undefined),
    onSuccess: onCreated,
    onError: (e) => onError(relayMessage(e, generic)),
  });
  useEffect(() => onBusy(enrol.isPending), [enrol.isPending, onBusy]);

  const valid =
    ready &&
    name.trim() &&
    dob &&
    gender &&
    state &&
    district &&
    (!pincode || /^\d{6}$/.test(pincode));

  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <p className="text-muted-foreground text-xs">
        {t("abdm_demographic_hint")}
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor="abdm-d-name">{t("abdm_name_as_on_aadhaar")}</Label>
        <Input
          id="abdm-d-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-d-dob">{t("abdm_date_of_birth")}</Label>
          <Input
            id="abdm-d-dob"
            type="date"
            value={dob}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setDob(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label>{t("abdm_gender")}</Label>
          <div className="flex gap-1">
            {(["M", "F", "O"] as const).map((g) => (
              <Button
                key={g}
                type="button"
                size="xs"
                variant={gender === g ? "default" : "outline"}
                onClick={() => setGender(g)}
              >
                {t(`abdm_gender_${g}`)}
              </Button>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-d-state">{t("abdm_state")}</Label>
          <select
            id="abdm-d-state"
            className={selectClass}
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              setDistrict("");
            }}
          >
            <option value="">
              {states.isLoading ? t("abdm_loading") : t("abdm_select")}
            </option>
            {lgdRows(states.data).map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-d-district">{t("abdm_district")}</Label>
          <select
            id="abdm-d-district"
            className={selectClass}
            value={district}
            disabled={!state}
            onChange={(e) => setDistrict(e.target.value)}
          >
            <option value="">
              {districts.isLoading ? t("abdm_loading") : t("abdm_select")}
            </option>
            {lgdRows(districts.data).map((d) => (
              <option key={d.code} value={d.code}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      {states.isError && (
        <p className="text-destructive text-xs">{t("abdm_lgd_unavailable")}</p>
      )}
      <div className="grid grid-cols-[1fr_2fr] gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-d-pin">{t("abdm_pincode")}</Label>
          <Input
            id="abdm-d-pin"
            inputMode="numeric"
            maxLength={6}
            value={pincode}
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-d-address">{t("abdm_address")}</Label>
          <Input
            id="abdm-d-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>
      </div>
      <Button
        type="button"
        disabled={!valid || enrol.isPending}
        onClick={() =>
          consent &&
          enrol.mutate({
            aadhaar,
            consent,
            name: name.trim(),
            date_of_birth: dob,
            gender,
            state_code: state,
            district_code: district,
            mobile,
            pincode: pincode || undefined,
            address: address.trim() || undefined,
          })
        }
      >
        {enrol.isPending ? <Spinner /> : <UserPen />}
        {enrol.isPending ? t("abdm_creating_abha") : t("abdm_create_abha")}
      </Button>
    </div>
  );
}
