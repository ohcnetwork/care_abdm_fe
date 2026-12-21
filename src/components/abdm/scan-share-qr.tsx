import { relayMessage } from "@/components/abdm/abha-wizard";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";
import {
  type CounterGroup,
  groupCounters,
  printCounter,
  resourceTypeLabel,
  useCounters,
} from "@/components/abdm/scan-share-shared";
import {
  type ScanShareArrival,
  type ScanShareCounter,
  type ScanShareResourceType,
  scanShareRoutes,
  tokenLabel,
} from "@/lib/api/identity";
import { query } from "@/lib/request";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  MapPin,
  Printer,
  QrCode,
  Ticket,
  UserRound,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";

/**
 * Scan & Share QRs (care_abdm_be `identity/abha/counters/`). Each QR is a counter code tied to a
 * CARE location or healthcare service. When a person scans it in the PHR app and approves the
 * share, care_abdm_be puts them in that resource's primary queue for today with the next CARE
 * token number, so the token shows on the queue screen with every other token.
 */

export function ResourceIcon({
  type,
  className,
}: {
  type: ScanShareResourceType;
  className?: string;
}) {
  const Icon = type === "healthcare_service" ? Building2 : MapPin;
  return <Icon className={cn("text-muted-foreground size-4", className)} />;
}

/** 1 QR as a CARE card: its label, code and token category, with the caller's actions. */
export function CounterCard({
  counter,
  actions,
}: {
  counter: ScanShareCounter;
  actions: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <QrCode className="text-muted-foreground size-4" />
          <span className="truncate">{counter.name || counter.code}</span>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono">{counter.code}</span>
          <Badge variant="neutral" size="sm">
            {counter.category
              ? `${counter.category.name} (${counter.category.shorthand})`
              : t("abdm_qr_default_category")}
          </Badge>
        </CardDescription>
        <CardAction className="flex gap-1">{actions}</CardAction>
      </CardHeader>
    </Card>
  );
}

/** The QR cards of a facility under their healthcare service or location. */
export function CounterGroups({
  groups,
  actions,
}: {
  groups: CounterGroup[];
  actions: (counter: ScanShareCounter) => React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4">
      {groups.map((group) => (
        <section key={group.key} className="grid gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <ResourceIcon type={group.type} />
            <span className="truncate">{group.name}</span>
            <Badge variant="neutral" size="sm">
              {resourceTypeLabel(group.type, t)}
            </Badge>
          </h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {group.counters.map((counter) => (
              <CounterCard
                key={counter.id}
                counter={counter}
                actions={actions(counter)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** The QR codes of a facility as cards, grouped under their healthcare service or location. */
export function ScanQrBoard({
  facilityId,
  onOpenPatient,
  emptyAction,
}: {
  facilityId: string;
  onOpenPatient?: (patientId: string) => void;
  emptyAction?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const counters = useCounters(facilityId);
  const [selected, setSelected] = useState<ScanShareCounter>();

  if (counters.isLoading)
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  if (counters.isError)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {relayMessage(counters.error, t("abdm_error_generic"))}
        </AlertDescription>
      </Alert>
    );
  const groups = groupCounters(counters.data?.results ?? []);
  if (groups.length === 0)
    return (
      <EmptyState
        icon={<QrCode className="text-primary size-6" />}
        title={t("abdm_qr_none")}
        action={emptyAction}
      />
    );

  return (
    <>
      <CounterGroups
        groups={groups}
        actions={(counter) => (
          <Button type="button" size="sm" onClick={() => setSelected(counter)}>
            <QrCode /> {t("abdm_show_qr")}
          </Button>
        )}
      />
      <CounterQrDialog
        counter={selected}
        facilityId={facilityId}
        onOpenChange={(open) => !open && setSelected(undefined)}
        onOpenPatient={onOpenPatient}
      />
    </>
  );
}

/** 1 QR, big enough to scan from a screen, and who shared at it today. */
export function CounterQrDialog({
  counter,
  facilityId,
  onOpenChange,
  onOpenPatient,
}: {
  counter?: ScanShareCounter;
  facilityId: string;
  onOpenChange: (open: boolean) => void;
  onOpenPatient?: (patientId: string) => void;
}) {
  const { t } = useTranslation();
  const svgId = counter ? `abdm-qr-${counter.id}` : "abdm-qr";
  return (
    <Dialog open={!!counter} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {counter && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ResourceIcon type={counter.resource.type} />
                {counter.resource.name}
              </DialogTitle>
              <DialogDescription>{t("abdm_qr_scan_help")}</DialogDescription>
            </DialogHeader>
            {counter.url ? (
              <div className="flex flex-col items-center gap-2">
                <QRCodeSVG
                  id={svgId}
                  value={counter.url}
                  size={260}
                  marginSize={2}
                  className="rounded-lg bg-white"
                />
                <div className="text-center">
                  <div className="font-medium">
                    {counter.name || counter.code}
                  </div>
                  <div className="text-muted-foreground font-mono text-xs">
                    {counter.hip_id} · {counter.code}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    printCounter(
                      counter,
                      svgId,
                      t("abdm_counter_qr_print_title"),
                    )
                  }
                >
                  <Printer /> {t("abdm_print")}
                </Button>
              </div>
            ) : (
              <Alert variant="warning">
                <AlertDescription>
                  {t("abdm_reg_qr_needs_hip")}
                </AlertDescription>
              </Alert>
            )}
            <CounterArrivals
              counterId={counter.id}
              facilityId={facilityId}
              onOpenPatient={onOpenPatient}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const ARRIVALS_POLL_MS = 5000;

/** Today's shares at 1 QR, refreshed while the dialog is open, so the desk sees each token as it is issued. */
export function CounterArrivals({
  counterId,
  facilityId,
  onOpenPatient,
}: {
  counterId: string;
  facilityId: string;
  onOpenPatient?: (patientId: string) => void;
}) {
  const { t } = useTranslation();
  const arrivals = useQuery({
    queryKey: ["abdm", "scan-share", "arrivals", facilityId, counterId],
    queryFn: query(scanShareRoutes.counterShares, {
      pathParams: { counterId },
      queryParams: { facility: facilityId },
      silent: true,
    }),
    refetchInterval: ARRIVALS_POLL_MS,
    retry: false,
  });
  const rows = arrivals.data?.results ?? [];
  return (
    <div className="grid gap-2 border-t pt-3">
      <div className="text-muted-foreground flex items-center gap-2 text-xs font-medium tracking-wide uppercase">
        <Ticket className="size-3.5" /> {t("abdm_qr_arrivals")}
      </div>
      {arrivals.isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t("abdm_qr_arrivals_none")}
        </p>
      ) : (
        <ul className="grid max-h-56 gap-1.5 overflow-y-auto">
          {rows.map((row) => (
            <ArrivalRow key={row.id} row={row} onOpenPatient={onOpenPatient} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ArrivalRow({
  row,
  onOpenPatient,
}: {
  row: ScanShareArrival;
  onOpenPatient?: (patientId: string) => void;
}) {
  const { t } = useTranslation();
  const time = new Date(row.created_date).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <li className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        {row.token && (
          <Badge variant="primary" size="sm" className="font-mono">
            {tokenLabel(row.token)}
          </Badge>
        )}
        <span className="truncate font-medium">
          {row.patient?.name ?? row.abha_address}
        </span>
        {row.status === "failed" && (
          <Badge variant="destructive" size="sm">
            {t("abdm_qr_reply_failed")}
          </Badge>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-muted-foreground text-xs">{time}</span>
        {row.patient && onOpenPatient && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("abdm_open_patient")}
            onClick={() => onOpenPatient(row.patient!.id)}
          >
            <UserRound className="size-4" />
          </Button>
        )}
      </div>
    </li>
  );
}
