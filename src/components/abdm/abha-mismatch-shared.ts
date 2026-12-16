import { HttpError } from "@/lib/request";

/** Non-component exports of `abha-mismatch.tsx` (the fast-refresh rule keeps them apart). */

type Demographics = {
  name: string;
  gender: string;
  year_of_birth: number | null;
};

export type AbhaMismatchDetail = {
  message: string;
  fields: ("name" | "gender" | "year_of_birth")[];
  abha: Demographics;
  patient: Demographics;
};

/**
 * care_abdm_be refuses `link_patient` with `abha_patient_mismatch` when the ABHA's name, gender
 * or year of birth differ from the patient's, and sends both sides (services/identity/abha_number/
 * demographics.py). `null` for any other error.
 */
export function abhaMismatchFrom(error: unknown): AbhaMismatchDetail | null {
  if (!(error instanceof HttpError)) return null;
  const raw = (error.cause as { raw_errors?: unknown[] } | undefined)
    ?.raw_errors?.[0] as Record<string, unknown> | undefined;
  if (!raw || raw.code !== "abha_patient_mismatch") return null;
  return {
    message: String(raw.msg ?? ""),
    fields: (raw.fields as AbhaMismatchDetail["fields"]) ?? [],
    abha: raw.abha as Demographics,
    patient: raw.patient as Demographics,
  };
}
