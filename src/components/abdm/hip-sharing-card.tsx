import {
  formatDay,
  formatTime,
  hiTypeLabel,
} from "@/components/abdm/care-context-state";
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
import {
  type BeHipConsent,
  type BeHipDataRequest,
  type BeLinkToken,
  type Results,
  isFuture,
} from "@/lib/api/hip";
import careApi from "@/lib/careApi";
import { mutate, query } from "@/lib/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  KeyRound,
  Link2,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { Fragment, useState } from "react";
import { pollWhile } from "@/lib/poll";

/**
 * M2 as HIP, for one patient: what this facility shares over ABDM beyond a single visit.
 *
 *  - The link token (HIP-initiated linking needs one per ABHA; ABDM caps requests and may block
 *    an ABHA for 24 h). The desk can request one and link every unlinked visit of the patient.
 *  - The consents other facilities (HIUs) hold for this facility's records, and under each the
 *    health-information requests and how their transfer went, per care context.
 *
 * care_abdm_be does all of this by itself; the card shows it and offers the manual nudges.
 * Mounted in the encounter tab and in the patient records section.
 */

type T = (key: string, options?: Record<string, unknown>) => string;
type Tone = "success" | "warning" | "destructive" | "neutral";

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "cause" in error) {
    const cause = (error as { cause?: Record<string, unknown> }).cause;
    const value = cause?.errors ?? cause?.message;
    if (typeof value === "string") return value;
  }
  return fallback;
}

const when = (at: string | null) =>
  at ? `${formatDay(at)} ${formatTime(new Date(at))}` : "—";

function tokenTone(token: BeLinkToken): Tone {
  if (isFuture(token.blocked_until)) return "destructive";
  if (token.status === "active") return "success";
  if (token.status === "requested") return "warning";
  return token.status === "failed" ? "destructive" : "neutral";
}

function consentTone(status: string): Tone {
  if (status === "GRANTED") return "success";
  if (status === "REVOKED" || status === "DENIED") return "destructive";
  return "neutral";
}

function transferTone(status: string): Tone {
  if (status === "transferred") return "success";
  if (status === "refused" || status === "failed") return "destructive";
  return "warning";
}

const OPEN_TRANSFERS = ["acknowledged", "transferring"];

function DataRequests({ consent, t }: { consent: BeHipConsent; t: T }) {
  const requests = useQuery<Results<BeHipDataRequest>>({
    queryKey: ["abdm", "hip", "data-requests", consent.consent_id],
    queryFn: query(careApi.hipDataRequests, {
      queryParams: { consent: consent.consent_id },
      silent: true,
    }),
    retry: false,
    refetchInterval: pollWhile<Results<BeHipDataRequest>>((data) =>
      data.results.some((r) => OPEN_TRANSFERS.includes(r.status))
        ? 10_000
        : false,
    ),
  });
  if (requests.isLoading) return <Skeleton className="h-10 w-full" />;
  if (requests.isError)
    return (
      <p className="text-destructive text-xs">
        {t("abdm_hip_requests_load_failed")}
      </p>
    );
  const rows = requests.data?.results ?? [];
  if (!rows.length)
    return (
      <p className="text-muted-foreground text-xs">
        {t("abdm_hip_requests_none")}
      </p>
    );
  return (
    <div className="grid gap-2">
      {rows.map((r: BeHipDataRequest) => {
        const ok = r.entries.filter((e) => e.hiStatus === "OK").length;
        const errored = r.entries.filter((e) => e.hiStatus === "ERRORED");
        return (
          <div key={r.id} className="grid gap-1 rounded-md border p-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={transferTone(r.status)} size="sm">
                {t(`abdm_hip_transfer_${r.status}`)}
              </Badge>
              <span className="text-muted-foreground">
                {t("abdm_fetch_range")}{" "}
                {r.date_from ? formatDay(r.date_from) : "—"} –{" "}
                {r.date_to ? formatDay(r.date_to) : "—"}
              </span>
              <span className="text-muted-foreground tabular-nums">
                {t("abdm_hip_transfer_summary", {
                  ok,
                  errored: errored.length,
                  pages: r.pages,
                })}
              </span>
              <span className="text-muted-foreground ml-auto">
                {when(r.transferred_at ?? r.created_date)}
              </span>
            </div>
            {r.last_error && (
              <span className="text-destructive">
                {r.last_error}
                {r.error_code && ` (${r.error_code})`}
              </span>
            )}
            {errored.map((e, i) => (
              <span key={i} className="text-destructive font-mono">
                {e.careContextReference}: {e.description}
              </span>
            ))}
            <span className="text-muted-foreground font-mono select-all">
              {r.transaction_id}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function HipSharingCard({ patientId }: { patientId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  const tokens = useQuery<Results<BeLinkToken>>({
    queryKey: ["abdm", "hip", "link-tokens", patientId],
    queryFn: query(careApi.linkTokens, {
      queryParams: { patient: patientId },
      silent: true,
    }),
    retry: false,
    refetchInterval: pollWhile<Results<BeLinkToken>>((data) =>
      data.results[0]?.status === "requested" ? 5000 : false,
    ),
  });
  const consents = useQuery<Results<BeHipConsent>>({
    queryKey: ["abdm", "hip", "consents", patientId],
    queryFn: query(careApi.hipConsents, {
      queryParams: { patient: patientId },
      silent: true,
    }),
    retry: false,
  });

  const start = () => {
    setActionError(undefined);
    setNotice(undefined);
  };
  const generate = useMutation({
    mutationFn: mutate(careApi.generateLinkToken, { silent: true }),
    onMutate: start,
    onSuccess: () =>
      qc.invalidateQueries({
        queryKey: ["abdm", "hip", "link-tokens", patientId],
      }),
    onError: (e) => setActionError(errorMessage(e, t("abdm_hip_token_failed"))),
  });
  const linkAll = useMutation({
    mutationFn: mutate(careApi.patientCareContextsLink, { silent: true }),
    onMutate: start,
    onSuccess: (r: Results<unknown>) => {
      setNotice(t("abdm_hip_link_all_queued", { count: r.results.length }));
      qc.invalidateQueries({ queryKey: ["abdm", "encounter"] });
    },
    onError: (e) => setActionError(errorMessage(e, t("abdm_cc_link_failed"))),
  });

  const token = tokens.data?.results[0];
  const blocked = token && isFuture(token.blocked_until);
  const busy = generate.isPending || linkAll.isPending;
  const rows = consents.data?.results ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="text-muted-foreground size-4" />
          {t("abdm_hip_title")}
        </CardTitle>
        <CardDescription>{t("abdm_hip_intro")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
          <KeyRound className="text-muted-foreground size-4" />
          <span className="font-medium">{t("abdm_hip_token")}</span>
          {tokens.isLoading ? (
            <Skeleton className="h-5 w-24" />
          ) : token ? (
            <>
              <Badge variant={tokenTone(token)} size="sm">
                {t(
                  blocked
                    ? "abdm_hip_token_blocked"
                    : `abdm_hip_token_${token.status}`,
                )}
              </Badge>
              <span className="text-muted-foreground text-xs">
                {blocked
                  ? t("abdm_hip_token_blocked_until", {
                      when: when(token.blocked_until),
                    })
                  : token.expires_at
                    ? t("abdm_hip_token_expires", {
                        when: when(token.expires_at),
                      })
                    : when(token.requested_at)}
              </span>
              {token.last_error && token.status !== "active" && (
                <span className="text-destructive basis-full text-xs">
                  {token.last_error}
                  {token.error_code && ` (${token.error_code})`}
                </span>
              )}
            </>
          ) : (
            <span className="text-muted-foreground text-xs">
              {t("abdm_hip_token_none")}
            </span>
          )}
        </div>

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

        <div className="grid gap-2">
          <span className="text-sm font-medium">{t("abdm_hip_consents")}</span>
          {consents.isLoading ? (
            <Skeleton className="h-16 w-full rounded-md" />
          ) : consents.isError ? (
            <p className="text-destructive text-sm">
              {t("abdm_hip_consents_load_failed")}
            </p>
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t("abdm_hip_consents_none")}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-6" />
                  <TableHead>{t("abdm_hip_consent_hiu")}</TableHead>
                  <TableHead>{t("abdm_cc_hi_types")}</TableHead>
                  <TableHead>{t("abdm_fetch_range")}</TableHead>
                  <TableHead>{t("abdm_hip_consent_erase")}</TableHead>
                  <TableHead>{t("abdm_tab_status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => {
                  const expanded = open === c.id;
                  return (
                    <Fragment key={c.id}>
                      <TableRow
                        className="cursor-pointer"
                        onClick={() => setOpen(expanded ? null : c.id)}
                      >
                        <TableCell>
                          {expanded ? (
                            <ChevronDown className="size-4" />
                          ) : (
                            <ChevronRight className="size-4" />
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="grid gap-0.5">
                            <span>{c.hiu_name || c.hiu_id || "—"}</span>
                            <span className="text-muted-foreground text-xs">
                              {c.purpose.text ?? c.purpose.code ?? ""}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {c.hi_types.map((h) => hiTypeLabel(t, h)).join(", ")}
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          {c.date_from ? formatDay(c.date_from) : "—"} –{" "}
                          {c.date_to ? formatDay(c.date_to) : "—"}
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          {c.data_erase_at ? formatDay(c.data_erase_at) : "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant={consentTone(c.status)} size="sm">
                            {c.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                      {expanded && (
                        <TableRow>
                          <TableCell />
                          <TableCell colSpan={5}>
                            <div className="grid gap-2 py-1">
                              <span className="text-muted-foreground text-xs">
                                {t("abdm_hip_consent_contexts", {
                                  count: c.care_contexts.length,
                                })}
                              </span>
                              <DataRequests consent={c} t={t} />
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>
      <CardFooter className="flex flex-wrap items-center gap-3 border-t">
        <span className="text-muted-foreground text-xs">
          {t("abdm_hip_footer_hint")}
        </span>
        <div className="ml-auto flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || Boolean(blocked) || token?.status === "requested"}
            onClick={() => generate.mutate({ patient: patientId })}
          >
            {generate.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <KeyRound className="size-4" />
            )}
            {t("abdm_hip_token_request")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => linkAll.mutate({ patient: patientId })}
          >
            {linkAll.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Link2 className="size-4" />
            )}
            {t("abdm_hip_link_all")}
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
