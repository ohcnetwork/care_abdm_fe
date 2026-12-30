import AbhaWizard, {
  type AbhaWizardResult,
  formatAbhaNumber,
} from "@/components/abdm/abha-wizard";
import AbhaAlreadyLinked from "@/components/abdm/abha-already-linked";
import AbhaPatientMatches, {
  usePatientMatches,
} from "@/components/abdm/abha-patient-matches";
import ScanShareDialog from "@/components/abdm/scan-share-dialog";
import PluginComponent from "@/components/common/plugin-component";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { IdCard, QrCode, UserPlus, UserRound } from "lucide-react";
import { navigate } from "raviger";
import { useState } from "react";

/**
 * Slot: PatientSearchActions (care_fe/src/pluginTypes.ts:73-76), mounted next to
 * "Add patient" on the patient search page (PatientIndex.tsx:259-266) with a
 * primary-button className supplied by the host.
 *
 * Front-desk use case: the patient hands over an ABHA card / knows their ABHA
 * address / has their ABDM mobile. We log them into ABDM (OTP), then:
 *  - if a Care patient already carries that ABHA -> NHA's "already linked" message, the ABHA
 *    and CARE details side by side, and open them (no duplicate, no "register as new"),
 *  - if patients without an ABHA match it on mobile, name, gender and birth year -> link one
 *    (returning patient, CRT_ABHA_116),
 *  - otherwise -> registration form, prefilled from the ABHA profile via
 *    `?abdm_txn=<txnId>` (consumed by patient-registration-form.tsx).
 * The ABHA number is never typed into Care's own search box: it is verified by
 * ABDM before we trust it, and identifiers are only written server-side.
 *
 * "Scan & Share" opens scan-share-dialog.tsx: the patient behind a Scan & Share
 * token (care_abdm_be queues each share as a CARE token), and the facility's QRs.
 */
export default function AbdmPatientSearchActions({
  facilityId,
}: {
  facilityId: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [found, setFound] = useState<AbhaWizardResult>();
  const matches = usePatientMatches(
    found?.txnId,
    open && !found?.existingPatient,
  );

  // Both dialogs hand the desk to another page. Close them first, or the dialog stays over
  // the new page until the route change removes it.
  const closeDialogs = () => {
    setOpen(false);
    setInboxOpen(false);
  };

  const openPatient = (id: string) => {
    closeDialogs();
    navigate(`/facility/${facilityId}/patient/${id}`);
  };
  const registerTxn = (txnId: string) => {
    closeDialogs();
    navigate(
      `/facility/${facilityId}/patient/create?abdm_txn=${encodeURIComponent(txnId)}`,
    );
  };
  const register = (r: AbhaWizardResult) => registerTxn(r.txnId);

  return (
    <PluginComponent>
      <Button type="button" variant="tertiary" onClick={() => setOpen(true)}>
        <IdCard />
        {t("abdm_find_by_abha")}
      </Button>
      <Button
        type="button"
        variant="tertiary"
        onClick={() => setInboxOpen(true)}
      >
        <QrCode />
        {t("abdm_scan_share")}
      </Button>
      <ScanShareDialog
        facilityId={facilityId}
        open={inboxOpen}
        onOpenChange={setInboxOpen}
        onOpenPatient={openPatient}
      />
      <AbhaWizard
        open={open}
        onOpenChange={setOpen}
        initialMode="link"
        initialHint="abha-number"
        onComplete={setFound}
        renderDone={(r) => {
          const existing = r.existingPatient;
          const returning = matches.data ?? [];
          // One ABHA, one beneficiary: an ABHA already linked here opens that patient. No
          // "register as new" (TAGGING_UNIQUEPATIENTID_UNIQUEABHANUMBER, VRFY_ABHA_308).
          return {
            body: existing ? (
              <AbhaAlreadyLinked result={r} patient={existing} />
            ) : returning.length > 0 ? (
              <AbhaPatientMatches
                txnId={r.txnId}
                patients={returning}
                onLinked={openPatient}
              />
            ) : (
              <p className="text-muted-foreground text-center text-sm">
                {t("abdm_no_patient_for_abha", {
                  abha: formatAbhaNumber(r.abhaNumber) || r.abhaAddress,
                })}
              </p>
            ),
            footer: existing ? (
              <Button type="button" onClick={() => openPatient(existing.id)}>
                <UserRound /> {t("abdm_open_patient")}
              </Button>
            ) : (
              <Button
                type="button"
                variant={returning.length > 0 ? "outline" : "default"}
                disabled={matches.isLoading}
                onClick={() => register(r)}
              >
                <UserPlus />{" "}
                {t(
                  returning.length > 0
                    ? "abdm_none_of_these_register"
                    : "abdm_register_with_abha",
                )}
              </Button>
            ),
          };
        }}
      />
    </PluginComponent>
  );
}
