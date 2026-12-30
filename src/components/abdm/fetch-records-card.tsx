import {
  formatDay,
  formatTime,
  hiTypeLabel,
} from "@/components/abdm/care-context-state";
import ConsentRequestDialog from "@/components/abdm/consent-request-dialog";
import FhirRecordViewer from "@/components/abdm/fhir-record-viewer";
import {
  availableRecords,
  fromDateInput,
  toDateInput,
  fetchStatusKey,
  fetchTone,
  hiuQueryKey,
  latestFetch,
  requestInFlight,
  requestStatusKey,
  requestTone,
  useHiuState,
} from "@/components/abdm/hiu-state";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import type {
  HiuArtefact,
  HiuConsentRequest,
  HiuFetchRequest,
  HiuState,
} from "@/lib/api/hiu";
import careApi, {
  type AbdmConsentRequestCreate,
  type AbdmFetchedRecord,
} from "@/lib/careApi";
import { mutate, request } from "@/lib/request";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, Download, Eye, Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";

/**
 * 3rd card of the ABDM Records tab: "Records from other facilities" (ADR-014, M3 as HIU).
 *
 * The desk raises a consent request for this patient; the patient grants it in an ABHA app; the
 * plug fetches the artefacts, requests the data, decrypts the push and lists the records here.
 * The card is append-only: requests are listed newest first and rows never reshuffle; a request
 * grows a records table below it when records arrive. Every failure is shown (ADR-012 D7).
 *
 * care_abdm_be: "Check status" polls the HIE-CM (`consent_requests/refresh`); "Fetch again" asks
 * an artefact's HIP again, optionally for a narrower window (`artefacts/fetch_records`); each
 * transfer can be checked with the gateway (`artefacts/transfer_status`). Records are erased at
 * the consent's erase date, or at once on revoke, deny or expiry.
 *
 * Each request shows the patient (name, ABHA address, ABHA number) and what was asked; its
 * artefacts are folded in (one line per HIP when there are several, a note when the grant is narrower)
 * and each can be fetched from the HIE-CM again ("Re-check consent",
 * `artefacts/refetch`), which shows a revoke (HIU_FLOW_102, 104, 106, 202).
 */

const stamp = (value: string | null | undefined) =>
  value ? `${formatDay(value)} ${formatTime(new Date(value))}` : "\u2014";

function artefactTone(status: HiuArtefact["status"]) {
  if (status === "GRANTED") return "success" as const;
  if (status === "REVOKED" || status === "DENIED")
    return "destructive" as const;
  return "neutral" as const;
}

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "cause" in error) {
    const cause = (error as { cause?: Record<string, unknown> }).cause;
    const value = cause?.errors ?? cause?.message;
    if (typeof value === "string") return value;
  }
  return fallback;
}

function RecordRows({
  request,
  onOpen,
  t,
}: {
  request: HiuConsentRequest;
  onOpen: (record: AbdmFetchedRecord) => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  const records = request.artefacts.flatMap((a) => a.records);
  if (records.length === 0) return null;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("abdm_fetch_record")}</TableHead>
          <TableHead>{t("abdm_cc_hi_types")}</TableHead>
          <TableHead>{t("abdm_fetch_record_from")}</TableHead>
          <TableHead>{t("abdm_fetch_record_received")}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {records.map((record) => (
          <TableRow
            key={record.id}
            className={record.available ? undefined : "opacity-60"}
          >
            <TableCell>
              <div className="grid gap-0.5">
                <span>
                  {record.title ||
                    hiTypeLabel(t, record.hiType) ||
                    t("abdm_record_unknown_type")}
                </span>
                <span className="text-muted-foreground font-mono text-xs">
                  {record.careContextReference}
                </span>
              </div>
            </TableCell>
            <TableCell className="whitespace-nowrap">
              {hiTypeLabel(t, record.hiType) || "\u2014"}
            </TableCell>
            <TableCell>{record.hipName || record.hipId || "\u2014"}</TableCell>
            <TableCell className="text-xs whitespace-nowrap">
              {formatDay(record.receivedAt)}{" "}
              {formatTime(new Date(record.receivedAt))}
              {record.erasedAt && (
                <span className="text-muted-foreground block">
                  {t("abdm_fetch_record_erased")}
                </span>
              )}
            </TableCell>
            <TableCell className="text-right">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!record.available}
                onClick={() => onOpen(record)}
              >
                <Eye className="size-4" /> {t("abdm_fetch_record_open")}
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const grantedSummary = (
  artefact: HiuArtefact,
  t: (key: string, options?: Record<string, unknown>) => string,
) =>
  `${artefact.hiTypes.map((h) => hiTypeLabel(t, h)).join(", ") || "\u2014"} · ${
    artefact.dateFrom ? formatDay(artefact.dateFrom) : "\u2014"
  } – ${artefact.dateTo ? formatDay(artefact.dateTo) : "\u2014"}`;

/** Until when the consent lasts: the patient may have changed the expiry when granting it. */
function consentExpiry(request: HiuConsentRequest) {
  const granted = request.artefacts
    .map((a) => a.dataEraseAt)
    .filter((v): v is string => Boolean(v))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
  return granted.at(-1) ?? request.dataEraseAt;
}

/** True when the patient granted something other than what was asked. */
function grantDiffers(request: HiuConsentRequest, artefact: HiuArtefact) {
  const types = (list: string[]) => [...list].sort().join(",");
  const day = (v: string | null | undefined) => (v ? formatDay(v) : "");
  return (
    types(artefact.hiTypes) !== types(request.hiTypes) ||
    day(artefact.dateFrom) !== day(request.dateFrom) ||
    day(artefact.dateTo) !== day(request.dateTo)
  );
}

/**
 * The artefacts of a grant, folded into the request's own block: with one HIP the request line
 * already says it all, so only a narrower grant is noted; with several, one line per HIP.
 */
function ArtefactLines({
  request,
  busy,
  onRecheck,
  t,
}: {
  request: HiuConsentRequest;
  busy: boolean;
  onRecheck: (artefact: HiuArtefact) => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  const artefacts = request.artefacts;
  if (artefacts.length === 0) return null;
  if (artefacts.length === 1) {
    const [only] = artefacts;
    if (!grantDiffers(request, only)) return null;
    return (
      <p className="text-muted-foreground text-xs">
        {t("abdm_fetch_artefact_granted")}: {grantedSummary(only, t)}
      </p>
    );
  }
  return (
    <div className="grid gap-1 text-xs">
      {artefacts.map((artefact) => (
        <div key={artefact.id} className="flex flex-wrap items-center gap-2">
          <span>{artefact.hipName || artefact.hipId || "\u2014"}</span>
          <Badge variant={artefactTone(artefact.status)} size="sm">
            {t(requestStatusKey(artefact.status))}
          </Badge>
          <span className="text-muted-foreground">
            {stamp(artefact.statusChangedAt)}
            {grantDiffers(request, artefact) &&
              ` · ${grantedSummary(artefact, t)}`}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="ml-auto"
            disabled={busy}
            onClick={() => onRecheck(artefact)}
          >
            <RefreshCw className="size-3.5" />
            {t("abdm_fetch_artefact_recheck")}
          </Button>
        </div>
      ))}
    </div>
  );
}

/** The gateway's view of one transfer, read on demand (it is not stored). */
function TransferCheck({
  fetch,
  t,
}: {
  fetch: HiuFetchRequest;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  const check = useMutation({
    mutationFn: () =>
      request(careApi.transferStatus, {
        queryParams: { hi_request: fetch.id },
        silent: true,
      }),
  });
  const summary = check.data
    ? String(
        (check.data as { status?: unknown; hiRequestStatus?: unknown })
          .status ??
          (check.data as { hiRequestStatus?: unknown }).hiRequestStatus ??
          JSON.stringify(check.data),
      )
    : null;
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={!fetch.transactionId || check.isPending}
        onClick={() => check.mutate()}
      >
        {check.isPending ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Activity className="size-3.5" />
        )}
        {t("abdm_fetch_transfer_check")}
      </Button>
      {summary && (
        <span className="text-muted-foreground font-mono">{summary}</span>
      )}
      {check.isError && (
        <span className="text-destructive">
          {errorMessage(check.error, t("abdm_fetch_transfer_check_failed"))}
        </span>
      )}
    </span>
  );
}

/** "Fetch again": pick the artefact (one per HIP) and, optionally, a narrower window. */
function FetchAgainDialog({
  request: consentRequest,
  open,
  onOpenChange,
  onSubmit,
  pending,
  error,
  t,
}: {
  request: HiuConsentRequest | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (body: {
    artefact: string;
    date_from?: string;
    date_to?: string;
  }) => void;
  pending: boolean;
  /** The refusal of the last "Fetch again", shown here: the card behind the dialog is covered. */
  error?: string;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  const live = consentRequest?.artefacts.filter((a) => a.live) ?? [];
  const [artefactId, setArtefactId] = useState<string>("");
  const artefact: HiuArtefact | undefined =
    live.find((a) => a.id === artefactId) ?? live[0];
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const min = artefact?.dateFrom ? toDateInput(artefact.dateFrom) : undefined;
  const max = artefact?.dateTo ? toDateInput(artefact.dateTo) : undefined;
  const reset = (a?: HiuArtefact) => {
    setFrom(a?.dateFrom ? toDateInput(a.dateFrom) : "");
    setTo(a?.dateTo ? toDateInput(a.dateTo) : "");
  };
  const bad = Boolean(from && to && from > to);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setArtefactId(live[0]?.id ?? "");
          reset(live[0]);
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("abdm_fetch_again_title")}</DialogTitle>
          <DialogDescription>{t("abdm_fetch_again_intro")}</DialogDescription>
        </DialogHeader>
        {live.length > 1 && (
          <div className="grid gap-1.5">
            <Label>{t("abdm_fetch_record_from")}</Label>
            <div className="grid gap-1">
              {live.map((a) => (
                <Button
                  key={a.id}
                  type="button"
                  variant={a.id === artefact?.id ? "default" : "outline"}
                  size="sm"
                  className="justify-start"
                  onClick={() => {
                    setArtefactId(a.id);
                    reset(a);
                  }}
                >
                  {a.hipName || a.hipId}
                </Button>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="abdm-refetch-from">
              {t("abdm_fetch_again_from")}
            </Label>
            <Input
              id="abdm-refetch-from"
              type="date"
              value={from}
              min={min}
              max={max}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="abdm-refetch-to">{t("abdm_fetch_again_to")}</Label>
            <Input
              id="abdm-refetch-to"
              type="date"
              value={to}
              min={min}
              max={max}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        </div>
        {artefact && (
          <p className="text-muted-foreground text-xs">
            {t("abdm_fetch_again_granted", {
              from: artefact.dateFrom ? formatDay(artefact.dateFrom) : "\u2014",
              to: artefact.dateTo ? formatDay(artefact.dateTo) : "\u2014",
            })}
          </p>
        )}
        {error && <p className="text-destructive text-sm">{error}</p>}
        {bad && (
          <p className="text-destructive text-xs">
            {t("abdm_fetch_dialog_bad_range")}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            disabled={!artefact || bad || pending}
            onClick={() =>
              artefact &&
              onSubmit({
                artefact: artefact.id,
                date_from: from ? fromDateInput(from) : undefined,
                date_to: to ? fromDateInput(to, true) : undefined,
              })
            }
          >
            {pending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Download className="size-4" />
            )}
            {t("abdm_fetch_again")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RequestRow({
  request,
  busy,
  onRefresh,
  onFetch,
  onRecheck,
  onOpen,
  t,
}: {
  request: HiuConsentRequest;
  busy: boolean;
  onRefresh: () => void;
  onFetch: () => void;
  onRecheck: (artefact: HiuArtefact) => void;
  onOpen: (record: AbdmFetchedRecord) => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  const fetch = latestFetch(request);
  const inFlight = requestInFlight(request);
  const records = availableRecords(request);
  const liveArtefact = request.artefacts.some((a) => a.live);
  const expiry = consentExpiry(request);
  // An artefact's own gateway error (e.g. the HIP not acknowledging the consent notify) is not the
  // desk's to act on: it stays on the artefact.
  const failure = request.failure ?? fetch?.failure ?? null;
  return (
    <div className="grid gap-3 rounded-md border p-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="grid grow gap-0.5 text-sm">
          <span className="flex flex-wrap items-center gap-2">
            {request.beStatus === "pending" ? (
              <Badge variant="neutral" size="sm">
                {t("abdm_cr_status_pending")}
              </Badge>
            ) : (
              <Badge variant={requestTone(request.status)} size="sm">
                {t(requestStatusKey(request.status))}
              </Badge>
            )}
            {fetch && request.status === "GRANTED" && (
              <Badge variant={fetchTone(fetch.status)} size="sm">
                {t(fetchStatusKey(fetch.status))}
              </Badge>
            )}
            {inFlight && (
              <Loader2 className="text-muted-foreground size-3.5 animate-spin" />
            )}
          </span>
          <span className="text-xs">
            {t("abdm_fetch_patient", {
              name: request.patientName || "\u2014",
              address: request.abhaAddress || "\u2014",
              number: request.abhaNumber || "\u2014",
            })}
          </span>
          <span>
            {request.hiTypes.map((h) => hiTypeLabel(t, h)).join(", ")}
          </span>
          <span className="text-muted-foreground text-xs">
            {t("abdm_fetch_range")} {formatDay(request.dateFrom)} –{" "}
            {formatDay(request.dateTo)} · {request.purposeText} ·{" "}
            {request.hipName || t("abdm_fetch_all_providers")}
          </span>
          {expiry && (
            <span className="text-muted-foreground text-xs">
              {t("abdm_fetch_expiry_on", { when: stamp(expiry) })}
            </span>
          )}
          <span className="text-muted-foreground text-xs">
            {t("abdm_fetch_requested_by", {
              name: request.requestedBy || "\u2014",
              when: `${formatDay(request.requestedAt)} ${formatTime(new Date(request.requestedAt))}`,
            })}
            {request.decidedAt &&
              ` · ${t(requestStatusKey(request.status))} ${stamp(request.decidedAt)}`}
            {request.reason && ` · ${request.reason}`}
          </span>
        </div>
        <div className="flex shrink-0 gap-2">
          {(request.open ||
            request.status === "GRANTED" ||
            (fetch &&
              (fetch.status === "requested" ||
                fetch.status === "acknowledged"))) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onRefresh}
            >
              <RefreshCw className="size-4" /> {t("abdm_fetch_check")}
            </Button>
          )}
          {request.artefacts.length === 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onRecheck(request.artefacts[0])}
            >
              <RefreshCw className="size-4" />{" "}
              {t("abdm_fetch_artefact_recheck")}
            </Button>
          )}
          {request.status === "GRANTED" && liveArtefact && !inFlight && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onFetch}
            >
              <Download className="size-4" /> {t("abdm_fetch_again")}
            </Button>
          )}
        </div>
      </div>
      {failure && (
        <Alert variant={failure.retry === "after" ? "warning" : "destructive"}>
          <AlertDescription>
            {failure.what} {failure.nextStep}
          </AlertDescription>
        </Alert>
      )}
      {fetch && request.status === "GRANTED" && (
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="tabular-nums">
            {t("abdm_fetch_transfer_pages", { pages: fetch.pages })}
            {(fetch as HiuFetchRequest).dateFrom &&
              ` · ${formatDay((fetch as HiuFetchRequest).dateFrom!)} – ${formatDay(
                (fetch as HiuFetchRequest).dateTo ?? fetch.requestedAt,
              )}`}
          </span>
          <TransferCheck fetch={fetch as HiuFetchRequest} t={t} />
        </div>
      )}
      {request.status === "GRANTED" && expiry && (
        <p className="text-muted-foreground text-xs">
          {t(
            new Date(expiry).getTime() > Date.now()
              ? "abdm_fetch_erase_at"
              : "abdm_fetch_erased",
            { when: formatDay(expiry) },
          )}
        </p>
      )}
      {request.status === "GRANTED" && records === 0 && !failure && (
        <p className="text-muted-foreground text-xs">
          {inFlight
            ? t("abdm_fetch_waiting_for_records")
            : t("abdm_fetch_no_records_yet")}
        </p>
      )}
      <ArtefactLines
        request={request}
        busy={busy}
        onRecheck={onRecheck}
        t={t}
      />
      <RecordRows request={request} onOpen={onOpen} t={t} />
    </div>
  );
}

export default function FetchRecordsCard({
  patientId,
  facilityId,
}: {
  patientId: string;
  facilityId: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [record, setRecord] = useState<AbdmFetchedRecord | null>(null);
  const [actionError, setActionError] = useState<string>();
  const { data, isLoading, isError } = useHiuState(patientId, facilityId);

  const key = hiuQueryKey(patientId, facilityId);
  const apply = (next: HiuState) => qc.setQueryData(key, next);
  const reload = () => qc.invalidateQueries({ queryKey: key });
  const [refetchFor, setRefetchFor] = useState<HiuConsentRequest | null>(null);
  const create = useMutation<HiuState, unknown, AbdmConsentRequestCreate>({
    mutationFn: mutate(careApi.createConsentRequest, {
      pathParams: { patientId },
      silent: true,
    }),
    onMutate: () => setActionError(undefined),
    onSuccess: (next) => {
      apply(next);
      setDialogOpen(false);
    },
    onError: (error) =>
      setActionError(errorMessage(error, t("abdm_fetch_request_failed"))),
  });
  const refresh = useMutation({
    mutationFn: mutate(careApi.refreshConsentRequest, { silent: true }),
    onMutate: () => setActionError(undefined),
    onSuccess: reload,
    onError: (error) =>
      setActionError(errorMessage(error, t("abdm_fetch_action_failed"))),
  });
  const refetch = useMutation({
    mutationFn: mutate(careApi.fetchArtefactRecords, { silent: true }),
    onMutate: () => setActionError(undefined),
    onSuccess: () => {
      setRefetchFor(null);
      reload();
    },
    onError: (error) =>
      setActionError(errorMessage(error, t("abdm_fetch_action_failed"))),
  });

  const recheck = useMutation({
    mutationFn: mutate(careApi.refetchArtefact, { silent: true }),
    onMutate: () => setActionError(undefined),
    onSuccess: reload,
    onError: (error) =>
      setActionError(errorMessage(error, t("abdm_fetch_action_failed"))),
  });

  const busy =
    create.isPending ||
    refresh.isPending ||
    refetch.isPending ||
    recheck.isPending;
  const canRequest =
    Boolean(data?.facilityConfigured) &&
    Boolean(data?.callbackUrlSet) &&
    Boolean(data?.patientAbhaAddress);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Download className="text-muted-foreground size-4" />
          {t("abdm_fetch_title")}
        </CardTitle>
        <CardDescription>{t("abdm_fetch_intro")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {isLoading && <Skeleton className="h-24 w-full rounded-md" />}
        {isError && (
          <Alert variant="destructive">
            <AlertDescription>{t("abdm_fetch_load_failed")}</AlertDescription>
          </Alert>
        )}
        {data && !data.facilityConfigured && (
          <Alert variant="warning">
            <AlertDescription>
              {t("abdm_cc_status_facility_not_setup")}
            </AlertDescription>
          </Alert>
        )}
        {data && data.facilityConfigured && !data.callbackUrlSet && (
          <Alert variant="warning">
            <AlertDescription>
              {t("abdm_fetch_no_callback_url")}
            </AlertDescription>
          </Alert>
        )}
        {data && !data.patientAbhaAddress && (
          <Alert variant="warning">
            <AlertDescription>{t("abdm_tab_no_abha")}</AlertDescription>
          </Alert>
        )}
        {actionError && (
          <Alert variant="destructive">
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        )}
        {data && data.requests.length === 0 && canRequest && (
          <p className="text-muted-foreground text-sm">
            {t("abdm_fetch_none")}
          </p>
        )}
        {data?.requests.map((request) => (
          <RequestRow
            key={request.id}
            request={request}
            busy={busy}
            t={t}
            onRefresh={() => refresh.mutate({ consent_request: request.id })}
            onFetch={() => setRefetchFor(request)}
            onRecheck={(artefact) => recheck.mutate({ artefact: artefact.id })}
            onOpen={setRecord}
          />
        ))}
      </CardContent>
      <CardFooter className="flex items-center gap-3 border-t">
        <span className="text-muted-foreground text-xs">
          {t("abdm_fetch_footer_hint")}
        </span>
        <Button
          type="button"
          size="sm"
          className="ml-auto"
          disabled={!canRequest || busy}
          onClick={() => setDialogOpen(true)}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          {t("abdm_fetch_request")}
        </Button>
      </CardFooter>
      {data && (
        <ConsentRequestDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          state={data}
          facilityId={facilityId}
          onSubmit={(body) => create.mutate(body)}
          pending={create.isPending}
          error={actionError}
        />
      )}
      <FetchAgainDialog
        request={refetchFor}
        open={Boolean(refetchFor)}
        onOpenChange={(o) => {
          if (!o) {
            setRefetchFor(null);
            refetch.reset();
          }
        }}
        onSubmit={(body) => refetch.mutate(body)}
        pending={refetch.isPending}
        error={refetch.isError ? actionError : undefined}
        t={t}
      />
      <FhirRecordViewer
        patientId={patientId}
        record={record}
        onOpenChange={(open) => !open && setRecord(null)}
      />
    </Card>
  );
}
