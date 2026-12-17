import PluginComponent from "@/components/common/plugin-component";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { FileDown } from "lucide-react";
import { Link } from "raviger";

/**
 * Slot: PatientHomeActions (care_fe PatientProfile.tsx, the Actions column). Opens the patient's
 * ABDM records page: records from other facilities and the request for them.
 */
export default function AbdmPatientHomeActions({
  patient,
  facilityId,
  className,
}: {
  patient: { id: string };
  facilityId?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!facilityId || !patient?.id) return null;
  return (
    <PluginComponent>
      <Button asChild variant="outline" className={cn("w-full", className)}>
        <Link
          href={`/facility/${facilityId}/patient/${patient.id}/abdm`}
          basePath="/"
        >
          <FileDown className="size-4" /> {t("abdm_records_open")}
        </Link>
      </Button>
    </PluginComponent>
  );
}
