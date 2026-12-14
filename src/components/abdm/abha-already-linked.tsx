import type { AbhaWizardResult } from "@/components/abdm/abha-wizard";
import { formatAbhaNumber } from "@/components/abdm/abha-wizard";
import { useTranslation } from "@/hooks/use-translation";
import type { ExistingPatient } from "@/lib/careApi";
import { cn } from "@/lib/utils";
import { TriangleAlert } from "lucide-react";

/**
 * One ABHA is one beneficiary (TAGGING_UNIQUEPATIENTID_UNIQUEABHANUMBER, VRFY_ABHA_308,
 * CRT_ABHA_116): when the verified ABHA is already linked to a CARE patient, the desk sees NHA's
 * message and a comparison of what the ABHA holds beside what CARE holds, and opens that
 * patient. No second registration is offered.
 */

const GENDER: Record<string, string> = {
  M: "male",
  F: "female",
  O: "transgender",
  T: "transgender",
};

const norm = (v?: string | null) => (v ?? "").trim().toLowerCase();

/** dd-mm-yyyy (ABHA) or yyyy-mm-dd (CARE) to yyyy-mm-dd, for the comparison only. */
function isoDate(v?: string | null) {
  if (!v) return "";
  const dmy = v.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmy)
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  return v.slice(0, 10);
}

export default function AbhaAlreadyLinked({
  result,
  patient,
  className,
}: {
  result: AbhaWizardResult;
  patient: ExistingPatient;
  className?: string;
}) {
  const { t } = useTranslation();
  const p = result.profile;
  const abhaName =
    p?.name ??
    [p?.firstName, p?.middleName, p?.lastName].filter(Boolean).join(" ");
  const abhaDob =
    p?.yearOfBirth && p?.monthOfBirth && p?.dayOfBirth
      ? `${p.yearOfBirth}-${String(p.monthOfBirth).padStart(2, "0")}-${String(p.dayOfBirth).padStart(2, "0")}`
      : isoDate(p?.dob);
  const careDob =
    isoDate(patient.date_of_birth) ||
    (patient.year_of_birth ? String(patient.year_of_birth) : "");
  const rows: [string, string, string, boolean][] = [
    [
      "abdm_name",
      abhaName,
      patient.name,
      norm(abhaName) === norm(patient.name),
    ],
    [
      "abdm_gender",
      p?.gender ? (GENDER[p.gender] ?? p.gender) : "",
      patient.gender,
      norm(GENDER[p?.gender ?? ""] ?? p?.gender) === norm(patient.gender),
    ],
    [
      "abdm_dob",
      abhaDob,
      careDob,
      !!abhaDob && careDob.startsWith(abhaDob.slice(0, careDob.length)),
    ],
    [
      "abdm_mobile_number",
      p?.mobile ? String(p.mobile) : "",
      patient.phone_number,
      !!p?.mobile &&
        patient.phone_number
          ?.replace(/\D/g, "")
          .endsWith(String(p.mobile).replace(/\D/g, "").slice(-4)),
    ],
  ];
  return (
    <div
      className={cn(
        "grid gap-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/40",
        className,
      )}
    >
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
        <div className="min-w-0">
          <div className="font-semibold">{t("abdm_abha_linked_to_hmis")}</div>
          <div className="font-mono text-xs tracking-wider">
            {formatAbhaNumber(result.abhaNumber)}
            {result.abhaAddress ? ` · ${result.abhaAddress}` : ""}
          </div>
        </div>
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-muted-foreground text-left">
            <th className="py-1 font-medium" />
            <th className="py-1 font-medium">{t("abdm_compare_abha")}</th>
            <th className="py-1 font-medium">{t("abdm_compare_hmis")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, abha, care, same]) => (
            <tr
              key={label}
              className="border-t border-amber-200/60 align-top dark:border-amber-900/60"
            >
              <td className="text-muted-foreground py-1 pr-2">{t(label)}</td>
              <td className="py-1 pr-2 break-words">{abha || "—"}</td>
              <td
                className={cn(
                  "py-1 break-words",
                  !same &&
                    abha &&
                    care &&
                    "font-semibold text-amber-700 dark:text-amber-400",
                )}
              >
                {care || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-muted-foreground text-xs">
        {t("abdm_abha_linked_to_hmis_hint")}
      </p>
    </div>
  );
}
