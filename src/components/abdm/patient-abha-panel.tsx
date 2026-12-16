import AbhaWizard, {
  type AbhaWizardResult,
  formatAbhaNumber,
  relayMessage,
} from "@/components/abdm/abha-wizard";
import AbhaMismatch from "@/components/abdm/abha-mismatch";
import {
  type AbhaMismatchDetail,
  abhaMismatchFrom,
} from "@/components/abdm/abha-mismatch-shared";
import AbdmPatientRecordsSection from "@/components/abdm/patient-records-section";
import AbhaAccountActions from "@/components/abdm/abha-account-actions";
import DevFooter from "@/components/abdm/dev/dev-footer";
import {
  HeroFact,
  HeroIcon,
  HeroLayers,
  heroBadge,
  heroCard,
  heroGhost,
  heroMuted,
} from "@/components/abdm/hero";
import PluginComponent from "@/components/common/plugin-component";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";
import careApi, { type PatientAbhaStatus, abhaFileUrl } from "@/lib/careApi";
import { getHeaders, mutate, query } from "@/lib/request";
import { getPendingLink, setPendingLink } from "@/lib/pending-link";
import { cn } from "@/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, CreditCard, IdCard, Link2, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Shared ABHA panel for an existing patient. Mounted from two host slots:
 *  - PatientDetailsTabDemographyGeneralInfo (Demography.tsx:172) — full card
 *  - PatientHomeActions (PatientProfile.tsx:177) — compact button
 * Data: GET /api/abdm/patients/<id>/abha; link: POST .../abha/link {txn_id}.
 */

export const abhaQueryKey = (patientId: string) => [
  "abdm",
  "patient",
  patientId,
];

export function usePatientAbha(patientId: string) {
  return useQuery({
    queryKey: abhaQueryKey(patientId),
    queryFn: query(careApi.patientAbha, {
      pathParams: { patientId },
      silent: true,
    }),
    retry: false,
  });
}

/** Fetch the authenticated card binary into an object URL for <img>. */
function useAuthedImage(url: string | null) {
  const [src, setSrc] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!url) return;
    let objectUrl: string | undefined;
    const ctrl = new AbortController();
    setSrc(undefined);
    setError(undefined);
    fetch(new URL(url, window.CARE_API_URL), {
      headers: getHeaders(),
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          const first = Array.isArray(body.errors) ? body.errors[0] : undefined;
          throw new Error(
            first?.msg ?? body.message ?? body.errors ?? `HTTP ${res.status}`,
          );
        }
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(String(e.message ?? e));
      });
    return () => {
      ctrl.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);
  return { src, error };
}

function AbhaCardDialog({
  abhaId,
  open,
  onOpenChange,
}: {
  abhaId?: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useTranslation();
  const url = open && abhaId ? abhaFileUrl(abhaId, "card") : null;
  const { src, error } = useAuthedImage(url);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("abdm_abha_card")}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-48 items-center justify-center">
          {error ? (
            <p className="text-destructive text-sm">{error}</p>
          ) : src ? (
            <img
              src={src}
              alt={t("abdm_abha_card")}
              className="max-h-[70vh] w-auto rounded-lg"
            />
          ) : (
            <Skeleton className="h-64 w-full" />
          )}
        </div>
        {src && (
          <div className="flex justify-end">
            <Button asChild variant="outline" size="sm">
              <a href={src} download="abha-card.png">
                {t("abdm_download")}
              </a>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function useLinkAbha(patientId: string) {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const [error, setError] = useState<string>();
  const [mismatch, setMismatch] = useState<AbhaMismatchDetail | null>(null);
  const m = useMutation<
    NonNullable<typeof careApi.patientAbhaLink.TResponse>,
    unknown,
    NonNullable<typeof careApi.patientAbhaLink.TRequest>
  >({
    mutationFn: mutate(careApi.patientAbhaLink, {
      pathParams: { patientId },
      silent: true,
    }),
    onMutate: () => {
      setError(undefined);
      setMismatch(null);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: abhaQueryKey(patientId) });
      // Host caches (PatientProfile.tsx:44, PatientHome.tsx:84) hold identifiers/extensions.
      qc.invalidateQueries({ queryKey: ["patient", patientId] });
      qc.invalidateQueries({ queryKey: ["patient-verify"] });
    },
    onError: (e) => {
      setMismatch(abhaMismatchFrom(e));
      setError(relayMessage(e, t("abdm_error_generic")));
    },
  });
  return { ...m, error, mismatch };
}

function CopyButton({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className={className}
      aria-label={t("abdm_copy")}
      onClick={() => {
        navigator.clipboard?.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? <ShieldCheck className="text-emerald-600" /> : <Copy />}
    </Button>
  );
}

export function AbhaPanel({
  patientId,
  phoneNumber,
  canWrite,
  className,
}: {
  patientId: string;
  phoneNumber?: string | null;
  canWrite: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const status = usePatientAbha(patientId);
  const link = useLinkAbha(patientId);
  const [wizard, setWizard] = useState(false);
  const [card, setCard] = useState(false);

  // The wizard only proves the ABHA; the link call is ours. Close the dialog when the link
  // succeeds — the panel below shows the result. A refusal keeps the dialog open and shows
  // the reason on the done step (`finishError`).
  const onComplete = (r: AbhaWizardResult) =>
    link.mutate({ txn_id: r.txnId }, { onSuccess: () => setWizard(false) });

  const s: PatientAbhaStatus | undefined = status.data;
  const linked = Boolean(s?.linked);
  // The ABHA this desk proved while registering the patient (patient-registration-form.tsx).
  const [pending, setPending] = useState(getPendingLink);
  const offerPending =
    canWrite && !!pending && status.isSuccess && !linked && !status.data?.id;
  const linkPending = () =>
    pending &&
    link.mutate(
      { txn_id: pending.abhaId },
      {
        onSuccess: () => {
          setPendingLink(null);
          setPending(null);
        },
      },
    );

  /*
   * A linked ABHA is an identity, so the panel takes the inverted hero face (ADR-017 decision 7),
   * the same as the care context of an encounter and the HPR ID on the user profile. The panel is
   * not a `Card`, so it trims the orbs itself with `overflow-hidden`. A patient with no ABHA keeps
   * the plain face: there is no identity to show yet.
   */
  return (
    <div className={cn("pr-4 sm:col-span-2", className)}>
      <div
        className={cn(
          "overflow-hidden rounded-xl",
          linked ? cn(heroCard, "ring-1") : "border",
        )}
      >
        {linked && <HeroLayers />}
        <div
          className={cn(
            "flex items-center justify-between gap-3 border-b px-4 py-2.5",
            linked && "border-white/15",
          )}
        >
          <div className="flex items-center gap-2 text-sm font-semibold whitespace-nowrap">
            {linked ? (
              <HeroIcon className="size-7">
                <IdCard className="size-4 text-white" />
              </HeroIcon>
            ) : (
              <IdCard className="text-primary size-4" />
            )}
            <span className={cn(linked && "text-white")}>
              {t("abdm_abha_short")}
            </span>
            {s?.linked && s.kyc_verified && (
              <Badge variant="success" size="sm" className={heroBadge}>
                <ShieldCheck /> {t("abdm_kyc_verified")}
              </Badge>
            )}
          </div>
          {s?.linked ? (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="xs"
                className={heroGhost}
                disabled={!s.card_available}
                title={
                  s.card_available ? undefined : t("abdm_card_unavailable")
                }
                onClick={() => setCard(true)}
              >
                <CreditCard /> {t("abdm_abha_card")}
              </Button>
              {s.id && (
                <AbhaAccountActions
                  patientId={patientId}
                  status={s}
                  canWrite={canWrite}
                  onRelogin={() => setWizard(true)}
                />
              )}
            </div>
          ) : (
            canWrite &&
            !status.isLoading && (
              <Button
                type="button"
                variant="default"
                size="xs"
                onClick={() => setWizard(true)}
              >
                <Link2 /> {t("abdm_link_abha")}
              </Button>
            )
          )}
        </div>

        <div className="px-4 py-3">
          {status.isLoading ? (
            <div className="grid gap-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-32" />
            </div>
          ) : status.isError ? (
            <p className="text-muted-foreground text-sm">
              {t("abdm_status_unavailable")}
            </p>
          ) : s?.linked ? (
            <div className="grid gap-3 lg:grid-cols-2">
              <HeroFact label={t("abdm_abha_number")}>
                <span className="flex items-center gap-1 font-mono text-base font-semibold tracking-wider whitespace-nowrap">
                  {formatAbhaNumber(s.abha_number)}
                  {s.abha_number && (
                    <CopyButton value={s.abha_number} className={heroGhost} />
                  )}
                </span>
              </HeroFact>
              <HeroFact label={t("abdm_abha_address")}>
                <span className="flex items-center gap-1 font-mono text-sm break-all">
                  {s.abha_address ?? "—"}
                  {s.abha_address && (
                    <CopyButton value={s.abha_address} className={heroGhost} />
                  )}
                </span>
              </HeroFact>
              {s.abha_linked_at && (
                <div className={cn("text-xs lg:col-span-2", heroMuted)}>
                  {t("abdm_linked_on", {
                    date: new Date(s.abha_linked_at).toLocaleString(),
                    source: t(`abdm_source_${s.abha_source ?? "unknown"}`),
                  })}
                </div>
              )}
            </div>
          ) : offerPending ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
              <div className="min-w-0 text-sm">
                <div className="font-semibold">
                  {t("abdm_pending_link_title")}
                </div>
                <div className="font-mono tracking-wider">
                  {formatAbhaNumber(pending.abhaNumber)}
                  {pending.abhaAddress && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {pending.abhaAddress}
                    </span>
                  )}
                </div>
                <div className="text-muted-foreground text-xs">
                  {t("abdm_pending_link_hint", { name: pending.name ?? "" })}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setPendingLink(null);
                    setPending(null);
                  }}
                >
                  {t("abdm_dismiss")}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  disabled={link.isPending}
                  onClick={linkPending}
                >
                  <Link2 /> {t("abdm_link_this_abha")}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              {t("abdm_not_linked_hint")}
            </p>
          )}
          {link.mismatch ? (
            <AbhaMismatch detail={link.mismatch} className="mt-2" />
          ) : (
            link.error && (
              <p
                className={cn(
                  "mt-2 text-sm",
                  linked ? "text-red-200" : "text-destructive",
                )}
              >
                {link.error}
              </p>
            )
          )}
        </div>
      </div>

      <AbhaWizard
        open={wizard}
        onOpenChange={setWizard}
        defaultMobile={phoneNumber?.replace(/\D/g, "").slice(-10) ?? ""}
        onComplete={onComplete}
        finishing={link.isPending}
        finishError={
          link.mismatch ? <AbhaMismatch detail={link.mismatch} /> : link.error
        }
      />
      {card && (
        <AbhaCardDialog
          abhaId={s?.id}
          open
          onOpenChange={(o) => !o && setCard(false)}
        />
      )}

      <DevFooter filters={{ patient: patientId }} className="mt-3" />
    </div>
  );
}

/** Minimal shape read from PatientRead (care_fe/src/types/emr/patient/patient.ts). */
type PatientLike = {
  id: string;
  phone_number?: string | null;
  permissions?: string[];
};

/** Slot: PatientDetailsTabDemographyGeneralInfo (pluginTypes.ts:62-66). */
export default function AbdmDemographyGeneralInfo({
  facilityId,
  patientId,
  patientData,
}: {
  facilityId: string;
  patientId: string;
  patientData: PatientLike;
}) {
  // Object-level permissions come from the host (PatientRead.permissions). Superusers
  // may carry none (PermissionContext.tsx:38); the backend is the real gate (403).
  const canWrite =
    !patientData.permissions?.length ||
    patientData.permissions.includes("can_write_patient");
  return (
    <PluginComponent>
      <AbhaPanel
        patientId={patientId}
        phoneNumber={patientData.phone_number}
        canWrite={canWrite}
      />
      {/* M2/M3: what this patient's records share with ABDM, and records fetched from others. */}
      <AbdmPatientRecordsSection patientId={patientId} facilityId={facilityId} />
    </PluginComponent>
  );
}
