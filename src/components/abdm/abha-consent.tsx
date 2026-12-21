import { Checkbox } from "@/components/ui/checkbox";
import { careGet } from "@/lib/api/be";
import {
  ABHA_CONSENT_VERSION,
  type AbhaConsentPayload,
} from "@/lib/api/identity";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { retryNetworkOnly } from "@/lib/request";

/**
 * NHA's ABHA consent screen (CRT_ABHA_102, CRT_ABHA_302, VRFY_ABHA_401), shown word for word
 * before an Aadhaar number leaves CARE: the terms and conditions with an explicit "I agree",
 * then the five declarations of the consent language, each with its own checkbox, then the
 * healthcare worker's confirmation (named from the login) and the beneficiary's (named from
 * what the screen holds). Nobody types either name. This is a government deployment, so the
 * word "government" stays in the declarations as NHA wrote them.
 *
 * The texts are the `abdm_abha_consent_*` keys of en.json; care_abdm_be stores which clause
 * ids were ticked, with the version, the logged-in user and the time (AbhaConsent).
 */

/** Clause ids, as care_abdm_be checks them for version 1.4. */
export const CONSENT_DECLARATIONS = [
  "aadhaar_voluntary",
  "other_document",
  "link_records",
  "share_records",
  "anonymization",
] as const;
export const CONSENT_REQUIRED = [
  "terms",
  "aadhaar_voluntary",
  "link_records",
  "share_records",
  "anonymization",
  "health_worker_confirmation",
  "beneficiary_confirmation",
] as const;

/** Every required clause ticked, and not the "document other than Aadhaar" declaration. */
export const consentComplete = (ticked: string[]) =>
  CONSENT_REQUIRED.every((c) => ticked.includes(c)) &&
  !ticked.includes("other_document");

export const consentPayload = (
  ticked: string[],
  beneficiaryName?: string,
): AbhaConsentPayload => ({
  version: ABHA_CONSENT_VERSION,
  clauses: CONSENT_REQUIRED.filter((c) => ticked.includes(c)),
  beneficiary_name: beneficiaryName?.trim() || undefined,
});

type CareUser = { username?: string; first_name?: string; last_name?: string };

/** The logged-in user's name, for the healthcare worker's confirmation. */
export function useHealthWorkerName() {
  const me = useQuery({
    retry: retryNetworkOnly,
    queryKey: ["abdm", "current-user"],
    queryFn: () => careGet<CareUser>("/api/v1/users/getcurrentuser/"),
    staleTime: 5 * 60 * 1000,
  });
  const u = me.data;
  return (
    [u?.first_name, u?.last_name].filter(Boolean).join(" ") || u?.username || ""
  );
}

function Clause({
  id,
  checked,
  onChange,
  disabled,
  children,
  className,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label
      htmlFor={`abdm-consent-${id}`}
      className={cn(
        "flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed",
        className,
      )}
    >
      <Checkbox
        id={`abdm-consent-${id}`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => onChange(v === true)}
        className="mt-0.5"
      />
      <span>{children}</span>
    </label>
  );
}

export default function AbhaConsent({
  ticked,
  onChange,
  beneficiaryName,
  disabled,
}: {
  ticked: string[];
  onChange: (ticked: string[]) => void;
  /** The patient's name as the screen holds it; NHA's placeholder when none is known yet. */
  beneficiaryName?: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const worker = useHealthWorkerName();
  const set = (id: string) => (v: boolean) =>
    onChange(
      v ? [...new Set([...ticked, id])] : ticked.filter((c) => c !== id),
    );
  const has = (id: string) => ticked.includes(id);
  const beneficiary =
    beneficiaryName?.trim() || t("abdm_abha_consent_beneficiary_unnamed");

  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <div className="grid gap-1.5">
        <div className="text-sm font-semibold">
          {t("abdm_abha_consent_terms_title")}
        </div>
        <div
          className="bg-muted/40 text-muted-foreground max-h-40 overflow-y-auto rounded-md border p-2.5 text-xs leading-relaxed"
          tabIndex={0}
        >
          {t("abdm_abha_consent_terms")}
        </div>
        <Clause
          id="terms"
          checked={has("terms")}
          onChange={set("terms")}
          disabled={disabled}
          className="font-medium"
        >
          {t("abdm_abha_consent_agree")}
        </Clause>
      </div>

      <div className="grid gap-2">
        <div className="text-xs font-semibold">
          {t("abdm_abha_consent_declare")}
        </div>
        {CONSENT_DECLARATIONS.map((id) => (
          <Clause
            key={id}
            id={id}
            checked={has(id)}
            onChange={set(id)}
            disabled={disabled}
          >
            {t(`abdm_abha_consent_${id}`)}
          </Clause>
        ))}
        {has("other_document") && (
          <p className="text-destructive pl-6 text-xs">
            {t("abdm_abha_consent_other_document_unavailable")}
          </p>
        )}
        <div className="grid gap-2 border-l-2 pl-4">
          <Clause
            id="health_worker_confirmation"
            checked={has("health_worker_confirmation")}
            onChange={set("health_worker_confirmation")}
            disabled={disabled || !worker}
          >
            {t("abdm_abha_consent_health_worker", {
              name: worker || "…",
            })}
          </Clause>
          <Clause
            id="beneficiary_confirmation"
            checked={has("beneficiary_confirmation")}
            onChange={set("beneficiary_confirmation")}
            disabled={disabled}
          >
            {t("abdm_abha_consent_beneficiary", { name: beneficiary })}
          </Clause>
        </div>
      </div>
    </div>
  );
}
