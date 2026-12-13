import {
  careContextQueryKey,
  formatDay,
  formatTime,
  hiTypeLabel,
  retryAfter,
  statusKey,
  toneFor,
  useCareContext,
  viewFor,
} from "@/components/abdm/care-context-state";
import FetchRecordsCard from "@/components/abdm/fetch-records-card";
import {
  HeroFact,
  HeroIcon,
  HeroLayers,
  heroBadge,
  heroCard,
  heroLead,
} from "@/components/abdm/hero";
import DevFooter from "@/components/abdm/dev/dev-footer";
import PluginComponent from "@/components/common/plugin-component";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useTranslation } from "@/hooks/use-translation";
import HipSharingCard from "@/components/abdm/hip-sharing-card";
import careApi, {
  type AbdmShareItem,
  type AbdmShareItemStatus,
} from "@/lib/careApi";
import { mutate } from "@/lib/request";
import { cn } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BellRing, Link2, Loader2, MessageSquare, Share2 } from "lucide-react";
import { useMemo, useState } from "react";

/**
 * Encounter tab "ABDM Records" (host `encounterTabs["abdm"]`, EncounterShow.tsx:192-200; the
 * host owns the label `ENCOUNTER_TAB__abdm`). care_abdm_be keeps one care context per visit,
 * offered for each record type it has; it links by itself (ABDM_HIP_LINK_ON) and the desk can
 * link now, notify ABDM of new record types, or SMS the patient. Rows are the record types.
 *
 * Layout is append-only: the header card keeps its height, rows are added below, never
 * reshuffled. A failure is never hidden (ADR-012 D7).
 */

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "cause" in error) {
    const cause = (error as { cause?: Record<string, unknown> }).cause;
    const value = cause?.errors ?? cause?.message;
    if (typeof value === "string") return value;
  }
  return fallback;
}

function itemTone(status: AbdmShareItemStatus) {
  if (status === "linked") return "success" as const;
  if (status === "queued") return "warning" as const;
  if (status === "failed") return "destructive" as const;
  return "neutral" as const;
}

function ItemRow({
  item,
  t,
}: {
  item: AbdmShareItem;
  t: (key: string) => string;
}) {
  const next = item.nextAttemptAt ? new Date(item.nextAttemptAt) : null;
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">
        {hiTypeLabel(t, item.hiType)}
      </TableCell>
      <TableCell>
        <div className="grid gap-0.5">
          <Badge variant={itemTone(item.status)} size="sm">
            {t(`abdm_item_status_${item.status}`)}
          </Badge>
          {item.status !== "linked" && next && next.getTime() > Date.now() && (
            <span className="text-muted-foreground text-xs">
              {t("abdm_item_retry_at")} {formatTime(next)}
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className="text-xs whitespace-nowrap">
        {item.status === "linked" && item.linkedAt
          ? `${formatDay(item.linkedAt)} ${formatTime(new Date(item.linkedAt))}`
          : "\u2014"}
      </TableCell>
      <TableCell className="text-muted-foreground text-xs tabular-nums">
        {item.attempts > 0 ? item.attempts : "\u2014"}
      </TableCell>
    </TableRow>
  );
}

export default function AbdmEncounterTab({
  encounter,
  patient,
}: {
  encounter: { id: string; facility: { id: string } };
  patient: { id: string };
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [actionError, setActionError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const { data, isLoading, isError } = useCareContext(encounter.id, patient.id);
  const context = data?.be.careContext ?? null;

  const refresh = () =>
    qc.invalidateQueries({ queryKey: careContextQueryKey(encounter.id) });
  const onError = (fallback: string) => (error: unknown) =>
    setActionError(errorMessage(error, t(fallback)));
  const start = () => {
    setActionError(undefined);
    setNotice(undefined);
  };

  const link = useMutation({
    mutationFn: mutate(careApi.encounterCareContextLink, {
      pathParams: { encounterId: encounter.id },
      silent: true,
    }),
    onMutate: start,
    onSuccess: refresh,
    onError: onError("abdm_cc_link_failed"),
  });
  const notify = useMutation({
    mutationFn: mutate(careApi.careContextNotify, { silent: true }),
    onMutate: start,
    onSuccess: () => {
      setNotice(t("abdm_tab_notify_sent"));
      refresh();
    },
    onError: onError("abdm_tab_notify_failed"),
  });
  const sms = useMutation({
    mutationFn: mutate(careApi.patientSmsNotify, { silent: true }),
    onMutate: start,
    onSuccess: () => setNotice(t("abdm_tab_sms_sent")),
    onError: onError("abdm_tab_sms_failed"),
  });

  const items = useMemo(() => data?.shareItems ?? [], [data?.shareItems]);
  const counts = useMemo(() => {
    const c: Record<AbdmShareItemStatus, number> = {
      staged: 0,
      queued: 0,
      linked: 0,
      failed: 0,
      excluded: 0,
    };
    for (const item of items) c[item.status] += 1;
    return c;
  }, [items]);
  const busy = link.isPending || notify.isPending || sms.isPending;
  const view = data ? viewFor(data) : undefined;
  const waitUntil = data ? retryAfter(data) : null;
  const canAct =
    Boolean(data?.facilityConfigured) && Boolean(data?.patientAbhaAddress);
  const canLink =
    canAct && !waitUntil && context?.status !== "linking" && view !== "shared";
  // New record types arrived on a linked visit: ABDM learns of them by a context notify.
  const unsent =
    context?.status === "linked"
      ? context.hi_types.filter((h) => !context.linked_hi_types.includes(h))
      : [];

  return (
    <PluginComponent>
      <div className="grid gap-4 p-1">
        {/*
         * Hero card. The visit summary carries the gradient, so the desk reads the
         * ABHA address and the share state first. `isolate` holds the decorative
         * layers in this card, and the card's own `overflow-hidden` trims them.
         */}
        <Card className={heroCard}>
          <HeroLayers />
          <CardHeader>
            <CardTitle className="flex items-center gap-3">
              <HeroIcon>
                <Link2 className="size-4.5 text-white" />
              </HeroIcon>
              <span className="text-base font-semibold text-white">
                {data?.careContext?.display ?? t("abdm_care_context")}
              </span>
              {view && (
                <Badge
                  variant={toneFor(view)}
                  size="sm"
                  className={cn("ml-auto", heroBadge)}
                >
                  {t(statusKey(view))}
                </Badge>
              )}
            </CardTitle>
            <CardDescription className={cn("max-w-3xl", heroLead)}>
              {t("abdm_tab_intro")}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <HeroFact label={t("abdm_abha_address")} mono>
              {data?.patientAbhaAddress || "\u2014"}
            </HeroFact>
            <HeroFact label={t("abdm_cc_reference")} mono>
              {data?.careContext?.referenceNumber ?? "\u2014"}
            </HeroFact>
            <HeroFact label={t("abdm_tab_shared_types")}>
              {context?.linked_hi_types.length
                ? context.linked_hi_types
                    .map((h) => hiTypeLabel(t, h))
                    .join(", ")
                : "\u2014"}
            </HeroFact>
            <HeroFact label={t("abdm_tab_linked")}>
              {context?.linked_at ? (
                <span className="grid gap-0.5">
                  <span>
                    {formatDay(context.linked_at)}{" "}
                    {formatTime(new Date(context.linked_at))}
                  </span>
                  <span className="text-xs opacity-80">
                    {t(
                      context.source === "user"
                        ? "abdm_tab_linked_via_user"
                        : "abdm_tab_linked_via_hip",
                    )}
                    {context.notified_at &&
                      ` · ${t("abdm_tab_notified_at")} ${formatDay(context.notified_at)}`}
                  </span>
                </span>
              ) : (
                "\u2014"
              )}
            </HeroFact>
          </CardContent>
          {(actionError ||
            notice ||
            isError ||
            data?.failure ||
            (data && !data.facilityConfigured) ||
            (data && !data.patientAbhaAddress)) && (
            <CardFooter className="grid gap-2 border-t border-white/15">
              {isError && (
                <Alert variant="destructive">
                  <AlertDescription>
                    {t("abdm_tab_load_failed")}
                  </AlertDescription>
                </Alert>
              )}
              {actionError && (
                <Alert variant="destructive">
                  <AlertDescription>{actionError}</AlertDescription>
                </Alert>
              )}
              {notice && (
                <Alert>
                  <AlertDescription>{notice}</AlertDescription>
                </Alert>
              )}
              {data && !data.facilityConfigured && (
                <Alert variant="warning">
                  <AlertDescription>
                    {t("abdm_cc_status_facility_not_setup")}
                  </AlertDescription>
                </Alert>
              )}
              {data && data.facilityConfigured && !data.patientAbhaAddress && (
                <Alert variant="warning">
                  <AlertDescription>{t("abdm_tab_no_abha")}</AlertDescription>
                </Alert>
              )}
              {data?.failure && (
                <Alert
                  variant={
                    data.failure.retry === "after" ? "warning" : "destructive"
                  }
                >
                  <AlertDescription className="grid gap-0.5">
                    <span>
                      {data.failure.what} {data.failure.nextStep}
                    </span>
                    {waitUntil && (
                      <span className="text-xs">
                        {t("abdm_cc_retry_after", {
                          time: formatTime(waitUntil),
                        })}
                      </span>
                    )}
                  </AlertDescription>
                </Alert>
              )}
            </CardFooter>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Share2 className="text-muted-foreground size-4" />
              {t("abdm_tab_records")}
            </CardTitle>
            <CardDescription>{t("abdm_tab_records_be_help")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {isLoading ? (
              <Skeleton className="h-32 w-full rounded-md" />
            ) : items.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {t("abdm_tab_no_records")}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("abdm_cc_hi_types")}</TableHead>
                    <TableHead>{t("abdm_tab_status")}</TableHead>
                    <TableHead>{t("abdm_tab_linked")}</TableHead>
                    <TableHead>{t("abdm_tab_attempts")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <ItemRow key={item.id} item={item} t={t} />
                  ))}
                </TableBody>
              </Table>
            )}
            {unsent.length > 0 && (
              <Alert variant="warning">
                <AlertDescription>
                  {t("abdm_tab_unsent_types", {
                    types: unsent.map((h) => hiTypeLabel(t, h)).join(", "),
                  })}
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
          <CardFooter className="flex flex-wrap items-center gap-3 border-t">
            <span className="text-muted-foreground text-xs tabular-nums">
              {counts.linked} {t("abdm_item_status_linked").toLowerCase()} ·{" "}
              {counts.staged} {t("abdm_item_status_staged").toLowerCase()} ·{" "}
              {counts.queued} {t("abdm_item_status_queued").toLowerCase()}
              {counts.failed > 0 &&
                ` · ${counts.failed} ${t("abdm_item_status_failed").toLowerCase()}`}
            </span>
            <div className="ml-auto flex flex-wrap gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!canAct || busy || !data?.be.patientId}
                onClick={() =>
                  data?.be.patientId &&
                  sms.mutate({ patient: data.be.patientId })
                }
              >
                <MessageSquare className="size-4" /> {t("abdm_tab_sms")}
              </Button>
              {context?.status === "linked" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => notify.mutate({ care_context: context.id })}
                >
                  <BellRing className="size-4" /> {t("abdm_tab_notify")}
                </Button>
              )}
              {view !== "shared" && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!canLink || busy}
                  onClick={() => link.mutate({})}
                >
                  {link.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Share2 className="size-4" />
                  )}
                  {t("abdm_tab_link_now")}
                </Button>
              )}
            </div>
          </CardFooter>
        </Card>

        {/* M2: who else holds this patient's records from here (consents, transfers, link token). */}
        <HipSharingCard patientId={patient.id} />

        {/* ADR-014: M3 as HIU. Consent requests are per patient; the entry point is the visit. */}
        <FetchRecordsCard
          patientId={patient.id}
          facilityId={encounter.facility.id}
        />
        {/* ADR-018: the developer entry, last and collapsed, so the tab above never moves. */}
        <DevFooter filters={{ encounter: encounter.id }} />
      </div>
    </PluginComponent>
  );
}
