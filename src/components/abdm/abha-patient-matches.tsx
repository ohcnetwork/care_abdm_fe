import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import careApi, { type ExistingPatient } from "@/lib/careApi";
import { setPendingLink } from "@/lib/pending-link";
import { mutate, query } from "@/lib/request";
import { relayMessage } from "@/components/abdm/abha-wizard";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link2, UserRoundCheck } from "lucide-react";

/**
 * Returning patient (CRT_ABHA_116): CARE patients without an ABHA whose mobile, name, gender and
 * year of birth all match the verified ABHA. The desk links the ABHA to one of them instead of
 * registering the same person twice.
 */
export function usePatientMatches(txnId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["abdm", "patient-matches", txnId],
    queryFn: query(careApi.abhaPatientMatches, {
      pathParams: { txnId: txnId ?? "" },
      silent: true,
    }),
    enabled: enabled && !!txnId,
    retry: false,
    gcTime: 0,
  });
}

function MatchRow({
  txnId,
  patient,
  onLinked,
}: {
  txnId: string;
  patient: ExistingPatient;
  onLinked: (patientId: string) => void;
}) {
  const { t } = useTranslation();
  const link = useMutation({
    mutationFn: mutate(careApi.patientAbhaLink, {
      pathParams: { patientId: patient.id },
      silent: true,
    }),
    onSuccess: () => {
      setPendingLink(null);
      onLinked(patient.id);
    },
  });
  return (
    <li className="bg-background grid gap-1 rounded-lg border p-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-medium">{patient.name}</div>
          <div className="text-muted-foreground text-xs">
            {[
              t(patient.gender),
              patient.date_of_birth ?? patient.year_of_birth,
              patient.phone_number,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={link.isPending}
          onClick={() => link.mutate({ txn_id: txnId })}
        >
          <Link2 /> {t("abdm_link_and_open")}
        </Button>
      </div>
      {link.error && (
        <p className="text-destructive text-xs" role="alert">
          {relayMessage(link.error, t("abdm_link_failed"))}
        </p>
      )}
    </li>
  );
}

export default function AbhaPatientMatches({
  txnId,
  patients,
  onLinked,
}: {
  txnId: string;
  patients: ExistingPatient[];
  onLinked: (patientId: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/40">
      <div className="flex items-start gap-2">
        <UserRoundCheck className="mt-0.5 size-4 shrink-0 text-amber-600" />
        <div>
          <div className="font-semibold">{t("abdm_returning_patient")}</div>
          <div className="text-muted-foreground text-xs">
            {t("abdm_returning_patient_hint")}
          </div>
        </div>
      </div>
      <ul className="grid gap-2">
        {patients.map((p) => (
          <MatchRow key={p.id} txnId={txnId} patient={p} onLinked={onLinked} />
        ))}
      </ul>
    </div>
  );
}
