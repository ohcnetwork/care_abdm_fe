import FetchRecordsCard from "@/components/abdm/fetch-records-card";
import PageHeadTitle from "@/components/common/page-head-title";
import PluginComponent from "@/components/common/plugin-component";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";
import { careGet } from "@/lib/api/be";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link } from "raviger";
import { retryNetworkOnly } from "@/lib/request";

type CarePatient = { id: string; name?: string };

/**
 * The patient's ABDM records page (/facility/:facilityId/patient/:patientId/abdm): records other
 * facilities hold, asked for with the patient's consent (M3), and the request button. Its own
 * page because care_fe's patient tabs are a fixed list with no plugin slot; the patient page
 * links here from the ABHA card and the Actions column.
 */
export default function AbdmPatientRecordsPage({
  facilityId,
  patientId,
}: {
  facilityId: string;
  patientId: string;
}) {
  const { t } = useTranslation();
  const patient = useQuery({
    retry: retryNetworkOnly,
    queryKey: ["abdm", "care-patient", patientId],
    queryFn: () => careGet<CarePatient>(`/api/v1/patient/${patientId}/`),
    staleTime: 5 * 60 * 1000,
  });
  const back = `/facility/${facilityId}/patient/${patientId}`;

  return (
    <PluginComponent>
      <PageHeadTitle title={t("abdm_records_page_title")} />
      <div className="mx-auto w-full max-w-4xl p-4 md:p-6">
        <Button asChild variant="ghost" size="sm">
          <Link href={back} basePath="/">
            <ArrowLeft className="size-4" /> {t("abdm_records_back")}
          </Link>
        </Button>
        <div className="mt-3 grid gap-1">
          <h1 className="text-2xl font-semibold">
            {t("abdm_records_page_title")}
          </h1>
          {patient.isLoading ? (
            <Skeleton className="h-4 w-40" />
          ) : patient.data?.name ? (
            <p className="text-muted-foreground text-sm">{patient.data.name}</p>
          ) : null}
        </div>
        <div className="mt-6">
          <FetchRecordsCard patientId={patientId} facilityId={facilityId} />
        </div>
      </div>
    </PluginComponent>
  );
}
