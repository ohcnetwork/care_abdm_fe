import type { AbhaMismatchDetail } from "@/components/abdm/abha-mismatch-shared";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { TriangleAlert } from "lucide-react";

const GENDER_KEYS: Record<string, string> = {
  M: "abdm_gender_m",
  F: "abdm_gender_f",
  O: "abdm_gender_o",
};

/** The ABHA's details beside the patient's, the differing rows marked, when linking was refused. */
export default function AbhaMismatch({
  detail,
  className,
}: {
  detail: AbhaMismatchDetail;
  className?: string;
}) {
  const { t } = useTranslation();
  const show = (
    field: AbhaMismatchDetail["fields"][number],
    side: "abha" | "patient",
  ) => {
    const value = detail[side][field];
    if (value === null || value === undefined || value === "") return "—";
    if (field === "gender") {
      const key = GENDER_KEYS[String(value)];
      return key ? t(key) : String(value);
    }
    return String(value);
  };
  const rows: AbhaMismatchDetail["fields"] = [
    "name",
    "gender",
    "year_of_birth",
  ];

  return (
    <div
      className={cn(
        "rounded-md border border-red-300 bg-red-50 p-3 text-left text-sm text-red-950",
        className,
      )}
      role="alert"
    >
      <p className="flex items-start gap-2 font-medium">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
        {t("abdm_abha_mismatch_title")}
      </p>
      <table className="mt-2 w-full border-collapse text-xs">
        <thead>
          <tr className="text-red-900/70">
            <th className="py-1 pr-2 text-left font-medium" />
            <th className="py-1 pr-2 text-left font-medium">
              {t("abdm_abha_mismatch_abha")}
            </th>
            <th className="py-1 text-left font-medium">
              {t("abdm_abha_mismatch_patient")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((field) => {
            const differs = detail.fields.includes(field);
            return (
              <tr
                key={field}
                className={cn(
                  "border-t border-red-200",
                  differs && "font-semibold",
                )}
              >
                <td className="py-1 pr-2 text-red-900/70">
                  {t(`abdm_abha_mismatch_${field}`)}
                </td>
                <td className="py-1 pr-2">{show(field, "abha")}</td>
                <td className="py-1">
                  {show(field, "patient")}
                  {differs && (
                    <span className="ml-1 text-red-700">
                      ({t("abdm_abha_mismatch_differs")})
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs">{t("abdm_abha_mismatch_help")}</p>
    </div>
  );
}
