import HipSharingCard from "@/components/abdm/hip-sharing-card";
import PluginComponent from "@/components/common/plugin-component";

/**
 * What this facility shares of the patient's records (M2: link token, consents other facilities
 * hold, transfers), outside any one visit. Records fetched from other facilities (M3) have their
 * own page (patient-records-page.tsx), linked from the ABHA card and the Actions column.
 */
export default function AbdmPatientRecordsSection({
  patientId,
}: {
  patientId: string;
}) {
  return (
    <PluginComponent>
      <div className="grid gap-4">
        <HipSharingCard patientId={patientId} />
      </div>
    </PluginComponent>
  );
}
