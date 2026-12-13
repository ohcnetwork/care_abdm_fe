import FetchRecordsCard from "@/components/abdm/fetch-records-card";
import HipSharingCard from "@/components/abdm/hip-sharing-card";
import PluginComponent from "@/components/common/plugin-component";

/**
 * ABDM records for a patient, outside any one visit: what this facility shares (M2: link token,
 * consents other facilities hold, transfers) and what it fetched from others (M3). The same two
 * cards the encounter tab shows, for a patient-level mount point.
 */
export default function AbdmPatientRecordsSection({
  patientId,
  facilityId,
}: {
  patientId: string;
  facilityId: string;
}) {
  return (
    <PluginComponent>
      <div className="grid gap-4">
        <HipSharingCard patientId={patientId} />
        <FetchRecordsCard patientId={patientId} facilityId={facilityId} />
      </div>
    </PluginComponent>
  );
}
