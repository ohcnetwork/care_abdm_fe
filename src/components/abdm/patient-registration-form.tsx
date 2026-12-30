import AbhaWizard, {
  type AbhaWizardResult,
  formatAbhaNumber,
} from "@/components/abdm/abha-wizard";
import PluginComponent from "@/components/common/plugin-component";
import AbhaAlreadyLinked from "@/components/abdm/abha-already-linked";
import AbhaPatientMatches, {
  usePatientMatches,
} from "@/components/abdm/abha-patient-matches";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import careApi, { type AbhaAccountProfile } from "@/lib/careApi";
import { setPendingLink } from "@/lib/pending-link";
import { query } from "@/lib/request";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ShieldCheck, UserRound, X } from "lucide-react";
import { navigate, useQueryParams } from "raviger";
import { useCallback, useEffect, useState } from "react";

/**
 * PatientRegistrationForm slot (care_fe/src/pluginTypes.ts:55-60); host mounts it
 * at PatientRegistration.tsx:410-416 and posts `extensions` from the form
 * (PatientRegistration.tsx:322-362 via useEntityExtensions.prepareForSubmit).
 *
 * The ABHA step fills the form, and the fields that came from ABHA (name, date of birth,
 * gender) are then read-only (NHA VRFY_ABHA_101/201/102/202/306, CRT_ABHA_305); address,
 * mobile and the rest stay editable. We set `extensions.abdm.abha` (the care_abdm_be
 * AbhaNumber id) and remember it for the new patient's page, which offers it for a one-click
 * confirm (lib/pending-link.ts, patient-abha-panel.tsx): CARE has no hook that links on save.
 *
 * 1 ABHA number is 1 beneficiary: an ABHA another patient already holds fills nothing here.
 * The desk sees NHA's "already linked" message with the two records side by side and opens
 * that patient (VRFY_ABHA_308).
 */
type HostForm = {
  setValue: (
    name: string,
    value: unknown,
    options?: { shouldDirty?: boolean },
  ) => void;
  getValues: (name: string) => unknown;
  /** react-hook-form's `watch(callback)`; the host passes the whole form. */
  watch?: (
    cb: (values: Record<string, unknown>, info: { name?: string }) => void,
  ) => { unsubscribe: () => void };
};

/** Filled from an ABHA, these cannot be changed on the form (VRFY_ABHA_101, 201, 102, 202, 306; CRT_ABHA_305). */
type LockedField = "name" | "gender" | "age_or_dob" | "date_of_birth";

const genderInput = () =>
  document.querySelector('[name="gender"]')?.closest('[role="radiogroup"]');

/** The host's date boxes together with its Date / Age switch; neither has a name to find it by. */
function birthDateInput() {
  for (const year of document.querySelectorAll('input[placeholder="YYYY"]')) {
    const row = year.closest('[data-slot="form-item"]')?.parentElement;
    if (row?.querySelector('[role="tablist"]')) return row;
  }
}

/**
 * Keep `values` in the host form while `active`: any change to a locked field is put back at
 * once, and the host's own inputs are made read-only where they can be found. The date boxes
 * keep their own text, so without `inert` they would show a typed date the form does not hold.
 */
function useLockedFields(
  form: HostForm,
  values: Partial<Record<LockedField, unknown>> | null,
) {
  useEffect(() => {
    if (!values) return;
    const names = Object.keys(values) as LockedField[];
    // `setValue` fires this watcher again; when the host normalises the value (a date, say), the
    // values never compare equal and the revert looped synchronously. Ignore our own write.
    let reverting = false;
    const sub = form.watch?.((all, info) => {
      const field = info.name as LockedField | undefined;
      if (reverting || !field || !names.includes(field)) return;
      if (all[field] === values[field]) return;
      reverting = true;
      try {
        form.setValue(field, values[field], { shouldDirty: true });
      } finally {
        reverting = false;
      }
    });
    const lock = () => {
      const name =
        document.querySelector<HTMLInputElement>('input[name="name"]');
      if (name) {
        name.readOnly = true;
        name.setAttribute("aria-readonly", "true");
      }
      if (values.gender) genderInput()?.setAttribute("inert", "");
      if (values.date_of_birth) birthDateInput()?.setAttribute("inert", "");
    };
    lock();
    const timer = window.setInterval(lock, 1000); // the host re-renders its inputs
    return () => {
      sub?.unsubscribe();
      window.clearInterval(timer);
      const name =
        document.querySelector<HTMLInputElement>('input[name="name"]');
      if (name) {
        name.readOnly = false;
        name.removeAttribute("aria-readonly");
      }
      genderInput()?.removeAttribute("inert");
      birthDateInput()?.removeAttribute("inert");
    };
  }, [form, values]);
}

type Props = {
  form: HostForm;
  facilityId?: string;
  patientId?: string;
  submitForm?: () => void;
};

/** ABDM dob is observed as strings; try dd-mm-yyyy and yyyy-mm-dd, else leave. */
function toIsoDate(dob?: string): string | undefined {
  if (!dob) return undefined;
  const dmy = dob.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy)
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dob)) return dob;
  return undefined;
}

/** Account profile carries dob split into parts; prefer them when whole. */
function isoFromParts(p: AbhaAccountProfile): string | undefined {
  if (p.yearOfBirth && p.monthOfBirth && p.dayOfBirth) {
    return `${p.yearOfBirth}-${p.monthOfBirth.padStart(2, "0")}-${p.dayOfBirth.padStart(2, "0")}`;
  }
  return toIsoDate(p.dob);
}

const GENDER_MAP: Record<string, string> = {
  M: "male",
  F: "female",
  O: "transgender",
};

type QParams = { abdm_txn?: string };

export default function AbdmPatientRegistrationForm({
  form,
  facilityId,
  patientId,
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<AbhaWizardResult>();
  /** What the ABHA put in the locked fields; null when no ABHA filled the form. */
  const [locked, setLocked] = useState<Partial<
    Record<LockedField, unknown>
  > | null>(null);
  useLockedFields(form, locked);
  const [{ abdm_txn }] = useQueryParams<QParams>();
  const matches = usePatientMatches(
    result?.txnId,
    !patientId && !result?.existingPatient,
  );

  // Arrived from "Find by ABHA" on the search page: the login already happened,
  // read the server-side transaction back and prefill. The txnId is opaque and
  // the backend re-derives everything from its own record (signals.py).
  const handoff = useQuery({
    queryKey: ["abdm", "transaction", abdm_txn],
    queryFn: query(careApi.transaction, {
      pathParams: { txnId: abdm_txn ?? "" },
      silent: true,
    }),
    enabled: !!abdm_txn && !patientId && !result,
    retry: false,
  });

  const apply = useCallback(
    (r: AbhaWizardResult) => {
      setResult(r);
      // One ABHA is one beneficiary: an ABHA another patient already holds fills nothing here,
      // and the desk is sent to that patient instead (VRFY_ABHA_308).
      if (r.existingPatient) {
        setLocked(null);
        form.setValue("extensions.abdm.abha", undefined, { shouldDirty: true });
        setPendingLink(null);
        return;
      }
      const p = r.profile;
      const lockedNow: Partial<Record<LockedField, unknown>> = {};
      if (p) {
        const name =
          p.name ??
          [p.firstName, p.middleName, p.lastName].filter(Boolean).join(" ");
        if (name) {
          form.setValue("name", name, { shouldDirty: true });
          lockedNow.name = name;
        }
        const iso = isoFromParts(p);
        if (iso) {
          form.setValue("age_or_dob", "dob");
          form.setValue("date_of_birth", iso, { shouldDirty: true });
          lockedNow.age_or_dob = "dob";
          lockedNow.date_of_birth = iso;
        }
        if (p.gender && GENDER_MAP[p.gender]) {
          form.setValue("gender", GENDER_MAP[p.gender], { shouldDirty: true });
          lockedNow.gender = GENDER_MAP[p.gender];
        }
        if (p.mobile) {
          form.setValue("phone_number", `+91${p.mobile}`, {
            shouldDirty: true,
          });
        }
        // Address/pincode only come from the account read-back (login flows); they stay editable.
        const address = [p.address, p.districtName, p.stateName]
          .filter(Boolean)
          .join(", ");
        if (address && !form.getValues("address")) {
          form.setValue("address", address, { shouldDirty: true });
        }
        if (p.pinCode && /^\d{6}$/.test(p.pinCode)) {
          form.setValue("pincode", Number(p.pinCode), { shouldDirty: true });
        }
      }
      setLocked(Object.keys(lockedNow).length ? lockedNow : null);
      form.setValue("extensions.abdm.abha", r.txnId, { shouldDirty: true });
      // The new patient's page offers this ABHA for the desk to confirm (patient-abha-panel.tsx),
      // on the patient whose name the ABHA filled in here.
      setPendingLink({
        abhaId: r.txnId,
        abhaNumber: r.abhaNumber,
        abhaAddress: r.abhaAddress,
        name: typeof lockedNow.name === "string" ? lockedNow.name : p?.name,
      });
    },
    [form],
  );

  useEffect(() => {
    const s = handoff.data;
    if (!s || result) return;
    apply({
      txnId: s.txnId,
      abhaNumber: s.ABHANumber,
      abhaAddress: s.preferredAbhaAddress,
      profile: s.profile,
      source: s.kind,
      existingPatient: s.existingPatient,
    });
  }, [handoff.data, result, apply]);

  // Editing an existing patient: the ABHA panel on the patient page owns linking.
  if (patientId) return null;

  const currentMobile = () => {
    const v = form.getValues("phone_number");
    return typeof v === "string" ? v.replace(/\D/g, "").slice(-10) : "";
  };

  const clear = () => {
    setResult(undefined);
    setLocked(null);
    form.setValue("extensions.abdm.abha", undefined, { shouldDirty: true });
    setPendingLink(null);
  };

  const linkedElsewhere = result?.existingPatient;

  return (
    <PluginComponent>
      {linkedElsewhere ? (
        <div className="grid gap-2">
          <AbhaAlreadyLinked result={result} patient={linkedElsewhere} />
          <div className="flex items-center justify-end gap-1">
            {facilityId && (
              <Button
                type="button"
                size="xs"
                onClick={() =>
                  navigate(
                    `/facility/${facilityId}/patient/${linkedElsewhere.id}`,
                  )
                }
              >
                <UserRound /> {t("abdm_open_patient")}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={clear}
              aria-label={t("abdm_remove")}
            >
              <X />
            </Button>
          </div>
        </div>
      ) : result ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
          <div className="flex min-w-0 items-center gap-3">
            <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
            <div className="min-w-0 text-sm">
              <div className="flex items-center gap-2">
                <span className="font-semibold">{t("abdm_abha_ready")}</span>
                {(result.source === "enrol_aadhaar" ||
                  result.profile?.kycVerified) && (
                  <Badge variant="success" size="sm">
                    <ShieldCheck /> {t("abdm_kyc_verified")}
                  </Badge>
                )}
              </div>
              <div className="font-mono tracking-wider">
                {formatAbhaNumber(result.abhaNumber)}
                {result.abhaAddress && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {result.abhaAddress}
                  </span>
                )}
              </div>
              <div className="text-muted-foreground text-xs">
                {t("abdm_will_link_on_save")}
              </div>
              {locked && (
                <div className="text-muted-foreground text-xs">
                  {t("abdm_abha_fields_locked")}
                </div>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={clear}
            aria-label={t("abdm_remove")}
          >
            <X />
          </Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
          <div className="text-sm">
            <div className="font-semibold">{t("abdm_abha")}</div>
            <div className="text-muted-foreground">
              {t("abdm_registration_hint")}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setOpen(true)}
          >
            {t("abdm_add_abha")}
          </Button>
        </div>
      )}

      {result && facilityId && !!matches.data?.length && (
        <AbhaPatientMatches
          txnId={result.txnId}
          patients={matches.data}
          onLinked={(id) => navigate(`/facility/${facilityId}/patient/${id}`)}
        />
      )}

      <AbhaWizard
        open={open}
        onOpenChange={setOpen}
        defaultMobile={currentMobile()}
        beneficiaryName={
          typeof form.getValues("name") === "string"
            ? (form.getValues("name") as string)
            : undefined
        }
        onComplete={(r) => {
          apply(r);
          // The form below now shows the result, so a done step would only hide it.
          setOpen(false);
        }}
      />
    </PluginComponent>
  );
}
