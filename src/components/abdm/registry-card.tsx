import FieldHelp, { type FieldHelpContent } from "@/components/abdm/field-help";
import MasterSelect from "@/components/abdm/master-select";
import { OtpField } from "@/components/abdm/otp-field";
import FailureNotice from "@/components/abdm/failure-notice";
import {
  type FailureNoticeProps,
  noticeFromError,
} from "@/components/abdm/failure-notice-shared";
import {
  HeroIcon,
  HeroLayers,
  heroBadge,
  heroCard,
  heroGhost,
  heroLead,
  heroMuted,
  heroPanel,
  heroSolid,
  heroTile,
} from "@/components/abdm/hero";
import { HFR_ID_RE } from "@/components/abdm/hfr-rules";
import { errorMessage, statusTone } from "@/components/abdm/nhpr-shared";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useTranslation } from "@/hooks/use-translation";
import { Checkbox } from "@/components/ui/checkbox";
import careApi, {
  type AbdmHfrFacility,
  type AbdmHfrSearchResult,
} from "@/lib/careApi";
import type {
  HfrRadiusQuery,
  HfrState,
  RegistryFacilityConfig,
} from "@/lib/api/registry";
import { mutate, query } from "@/lib/request";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Building2,
  CheckCircle2,
  CircleDashed,
  Link2,
  Loader2,
  LocateFixed,
  Power,
  RefreshCw,
  Search,
} from "lucide-react";
import { navigate } from "raviger";
import type { ReactNode } from "react";
import { useState } from "react";

/**
 * Setup page card "Health Facility Registry" (ADR-016). 1 card, 2 states.
 *
 * Not linked: find the registry record by ID or by name and state and link it, or start the HFR
 * registration wizard. Nobody types the HFR ID or the registered name into CARE: the registry is
 * the source, and the record is stored as it came (the 2026-09-14 name-mismatch refusal).
 *
 * Linked: the record read-only, the HIP name (the 1 typed field, what patients see), and the
 * services block: the HIP and HIU roles, the issued HIP and HIU IDs, the registration status
 * care_abdm_be keeps, and sync / deactivate. Layout is append-only: results grow below the fields.
 *
 * care_abdm_be links without an HPR session (`facility/link/`), so only the HFR registration
 * wizard is gated on one.
 */

const HIP_NAME_RE = /^[A-Za-z0-9 ]{1,15}$/;

/**
 * 1 registry record as a compact block: name, ID, status, type line, address line. On the inverted
 * hero face of the linked card, `inverted` gives the block a translucent white tile and pale
 * labels, because the muted token is unreadable there.
 */
export function RegistryRecord({
  record,
  action,
  className,
  inverted,
}: {
  record: Partial<AbdmHfrFacility>;
  action?: ReactNode;
  className?: string;
  inverted?: boolean;
}) {
  const quiet = inverted ? heroMuted : "text-muted-foreground";
  return (
    <div
      className={cn(
        "grid gap-2 text-sm",
        inverted ? heroTile : "rounded-md border p-3",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("font-medium", inverted && "text-white")}>
          {record.facilityName}
        </span>
        <span className={cn("font-mono text-xs", quiet)}>
          {record.facilityId}
        </span>
        {record.facilityStatus && (
          <Badge
            variant={statusTone(record.facilityStatus)}
            size="sm"
            className={cn(inverted && heroBadge)}
          >
            {record.facilityStatus}
          </Badge>
        )}
      </div>
      {[record.facilityType, record.ownership, record.systemOfMedicine].some(
        Boolean,
      ) && (
        <span className={cn("text-xs", quiet)}>
          {[record.facilityType, record.ownership, record.systemOfMedicine]
            .filter(Boolean)
            .join(" · ")}
        </span>
      )}
      {[record.address, record.districtName, record.stateName].some(
        Boolean,
      ) && (
        <span className={cn("text-xs", quiet)}>
          {[
            record.address,
            record.districtName,
            record.stateName,
            record.pincode,
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      )}
      {action && <div>{action}</div>}
    </div>
  );
}

/** The 3 values a registry name search needs (m4-search/02; the registry refuses one without the
 * state and the ownership, HIS-1070, observed 2026-09-21). */
export type RegistrySearchArgs = {
  name: string;
  state: string;
  ownership: string;
};

/**
 * The registry finder: lookup by ID, or search by name, state and ownership. Shared by the setup
 * card and the "Add a facility" wizard; the caller decides what "pick" does. Layout is append-only:
 * results grow below the fields.
 */
export function RegistryFinder({
  lookup,
  search,
  onPick,
  pickLabel,
  currentId,
  busy,
  idPrefix = "abdm-hfr",
  radius,
}: {
  lookup: (id: string) => Promise<AbdmHfrFacility>;
  search: (args: RegistrySearchArgs) => Promise<AbdmHfrSearchResult>;
  /** Search around a point (`searchWithinRadiusWithFilter`); the section shows only when given. */
  radius?: (args: HfrRadiusQuery) => Promise<AbdmHfrSearchResult>;
  onPick: (record: AbdmHfrFacility) => void;
  pickLabel: string;
  currentId?: string;
  busy?: boolean;
  idPrefix?: string;
}) {
  const { t } = useTranslation();
  const [lookupId, setLookupId] = useState("");
  const lookupValid = HFR_ID_RE.test(lookupId.trim());
  const [name, setName] = useState("");
  const [state, setState] = useState("");
  const [ownership, setOwnership] = useState("");
  const [searched, setSearched] = useState<RegistrySearchArgs | null>(null);
  const [error, setError] = useState<FailureNoticeProps>();
  const [lookedUp, setLookedUp] = useState<AbdmHfrFacility | null>(null);

  const lookupRun = useMutation<AbdmHfrFacility, unknown, string>({
    mutationFn: (id) => lookup(id.trim().toUpperCase()),
    onMutate: () => {
      setError(undefined);
      setLookedUp(null);
    },
    onSuccess: setLookedUp,
    onError: (e) => setError(noticeFromError(e, t("abdm_hfr_not_found"))),
  });
  const [near, setNear] = useState<HfrRadiusQuery | null>(null);
  const searchRun = useQuery<AbdmHfrSearchResult>({
    queryKey: [idPrefix, "hfr-search", searched, near],
    queryFn: () =>
      near && radius ? radius(near) : search(searched as RegistrySearchArgs),
    enabled: Boolean(near || (searched && searched.name.length >= 3)),
    retry: false,
  });
  const pending = Boolean(busy) || lookupRun.isPending;
  const canSearch =
    name.trim().length >= 3 && Boolean(state) && Boolean(ownership);
  const runSearch = () => {
    if (!canSearch) return;
    setNear(null);
    setSearched({ name: name.trim(), state, ownership });
  };

  return (
    <div className="grid gap-5">
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-lookup`}>
          {t("abdm_hfr_lookup_label")}
        </Label>
        <div className="flex gap-2">
          <Input
            id={`${idPrefix}-lookup`}
            className="font-mono uppercase"
            placeholder="IN1410000232"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && lookupValid) {
                e.preventDefault();
                lookupRun.mutate(lookupId);
              }
            }}
            maxLength={12}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-12 shrink-0 md:h-10"
            disabled={pending || !lookupValid}
            onClick={() => lookupRun.mutate(lookupId)}
          >
            {lookupRun.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Search className="size-4" />
            )}
            {t("abdm_hfr_lookup")}
          </Button>
        </div>
        {lookupId.trim() && !lookupValid ? (
          <p className="text-destructive text-xs" role="alert">
            {t("abdm_hfr_lookup_invalid")}
          </p>
        ) : (
          <p className="text-muted-foreground text-xs">
            {t("abdm_hfr_lookup_help")}
          </p>
        )}
      </div>

      {lookedUp && (
        <RegistryRecord
          record={lookedUp}
          action={
            <Button
              type="button"
              size="sm"
              disabled={pending || currentId === lookedUp.facilityId}
              onClick={() => onPick(lookedUp)}
            >
              <Link2 className="size-4" />
              {currentId === lookedUp.facilityId
                ? t("abdm_hfr_linked_badge")
                : pickLabel}
            </Button>
          }
        />
      )}

      <div className="grid gap-1.5">
        <span className="text-sm font-medium">
          {t("abdm_hfr_search_label")}
        </span>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="grid gap-1">
            <Label htmlFor={`${idPrefix}-search-name`} className="text-xs">
              {t("abdm_facility_name")}
            </Label>
            <Input
              id={`${idPrefix}-search-name`}
              placeholder={t("abdm_hfr_search_name")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  runSearch();
                }
              }}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${idPrefix}-search-state`} className="text-xs">
              {t("abdm_hfr_state")}
            </Label>
            <MasterSelect
              id={`${idPrefix}-search-state`}
              kind="lgd-states"
              value={state}
              onChange={setState}
              placeholder={t("abdm_hfr_select_state")}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${idPrefix}-search-ownership`} className="text-xs">
              {t("abdm_hfr_ownership")}
            </Label>
            <MasterSelect
              id={`${idPrefix}-search-ownership`}
              kind="facility-master"
              params={{ type: "OWNER" }}
              value={ownership}
              onChange={setOwnership}
              placeholder={t("abdm_hfr_pick_ownership")}
            />
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-12 w-full md:h-10"
              disabled={pending || !canSearch}
              onClick={runSearch}
            >
              <Search className="size-4" /> {t("abdm_hfr_search")}
            </Button>
          </div>
        </div>
        <p className="text-muted-foreground text-xs">
          {t("abdm_hfr_search_help")}
        </p>
      </div>
      {radius && (
        <RadiusSearch
          idPrefix={idPrefix}
          busy={pending}
          onSearch={(args) => {
            setSearched(null);
            setNear(args);
          }}
        />
      )}
      {(searched || near) && (
        <div className="grid gap-2">
          {searchRun.isFetching && (
            <span className="text-muted-foreground flex items-center gap-2 text-xs">
              <Loader2 className="size-3 animate-spin" />{" "}
              {t("abdm_hfr_searching")}
            </span>
          )}
          {searchRun.isError && (
            <span className="text-destructive text-xs">
              {errorMessage(searchRun.error, t("abdm_hfr_search_failed"))}
            </span>
          )}
          {searchRun.data && searchRun.data.facilities.length === 0 && (
            <span className="text-muted-foreground text-xs">
              {t("abdm_hfr_search_none")}
            </span>
          )}
          {searchRun.data && searchRun.data.facilities.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("abdm_facility_name")}</TableHead>
                  <TableHead>{t("abdm_hfr_facility_id")}</TableHead>
                  <TableHead>{t("abdm_hfr_status")}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {searchRun.data.facilities.map((f) => (
                  <TableRow key={f.facilityId || f.facilityName}>
                    <TableCell>
                      <div className="grid gap-0.5">
                        <span>{f.facilityName}</span>
                        <span className="text-muted-foreground text-xs">
                          {[f.facilityType, f.districtName, f.stateName]
                            .filter(Boolean)
                            .join(", ")}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {f.facilityId || "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusTone(f.facilityStatus)} size="sm">
                        {f.facilityStatus || "—"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={
                          pending || !f.facilityId || currentId === f.facilityId
                        }
                        onClick={() => onPick(f)}
                      >
                        <Link2 className="size-4" /> {pickLabel}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {searchRun.data &&
            searchRun.data.total > searchRun.data.facilities.length && (
              <span className="text-muted-foreground text-xs">
                {t("abdm_hfr_search_more", {
                  total: String(searchRun.data.total),
                })}
              </span>
            )}
        </div>
      )}
      {error && <FailureNotice {...error} />}
    </div>
  );
}

/**
 * "Near a place": HFR's radius search around a latitude and longitude (the browser's location or
 * typed), with an optional name filter. Collapsed by default: the ID and the name search come first.
 */
function RadiusSearch({
  idPrefix,
  busy,
  onSearch,
}: {
  idPrefix: string;
  busy: boolean;
  onSearch: (args: HfrRadiusQuery) => void;
}) {
  const { t } = useTranslation();
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [km, setKm] = useState("5");
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");
  const latN = Number(lat);
  const lonN = Number(lon);
  const kmN = Number(km);
  const valid =
    lat.trim() !== "" &&
    lon.trim() !== "" &&
    Math.abs(latN) <= 90 &&
    Math.abs(lonN) <= 180 &&
    kmN > 0 &&
    kmN <= 100;
  const locate = () => {
    if (!navigator.geolocation) {
      setGeoError(t("abdm_reg_radius_no_location"));
      return;
    }
    setLocating(true);
    setGeoError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLon(pos.coords.longitude.toFixed(6));
        setLocating(false);
      },
      () => {
        setGeoError(t("abdm_reg_radius_no_location"));
        setLocating(false);
      },
      { timeout: 10_000 },
    );
  };
  return (
    <details className="grid gap-2 text-sm">
      <summary className="cursor-pointer font-medium">
        {t("abdm_reg_radius_title")}
      </summary>
      <div className="grid gap-2 pt-2">
        <p className="text-muted-foreground text-xs">
          {t("abdm_reg_radius_help")}
        </p>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_6rem_auto]">
          <div className="grid gap-1">
            <Label htmlFor={`${idPrefix}-lat`} className="text-xs">
              {t("abdm_reg_latitude")}
            </Label>
            <Input
              id={`${idPrefix}-lat`}
              inputMode="decimal"
              placeholder="12.9716"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${idPrefix}-lon`} className="text-xs">
              {t("abdm_reg_longitude")}
            </Label>
            <Input
              id={`${idPrefix}-lon`}
              inputMode="decimal"
              placeholder="77.5946"
              value={lon}
              onChange={(e) => setLon(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${idPrefix}-km`} className="text-xs">
              {t("abdm_reg_radius_km")}
            </Label>
            <Input
              id={`${idPrefix}-km`}
              inputMode="numeric"
              value={km}
              onChange={(e) => setKm(e.target.value)}
            />
          </div>
          <div className="flex items-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-12 md:h-10"
              disabled={locating}
              onClick={locate}
              aria-label={t("abdm_reg_radius_locate")}
            >
              {locating ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <LocateFixed className="size-4" />
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-12 md:h-10"
              disabled={busy || !valid}
              onClick={() =>
                onSearch({ centerLat: latN, centerLon: lonN, radiusInKm: kmN })
              }
            >
              <Search className="size-4" /> {t("abdm_hfr_search")}
            </Button>
          </div>
        </div>
        {geoError && (
          <span className="text-destructive text-xs">{geoError}</span>
        )}
      </div>
    </details>
  );
}

function StatusLine({
  done,
  label,
  value,
  inverted,
}: {
  done: boolean;
  label: string;
  value: string;
  inverted?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs",
        inverted
          ? done
            ? "text-white"
            : heroMuted
          : done
            ? "text-green-800"
            : "text-muted-foreground",
      )}
    >
      {done ? (
        <CheckCircle2 className="size-3.5" />
      ) : (
        <CircleDashed className="size-3.5" />
      )}
      {label}: {value}
    </span>
  );
}

export default function RegistryCard({
  facilityId,
  config,
  hipNameHelp,
  dirty,
  busy,
  onChange,
  onLinked,
  onRegisterServices,
}: {
  facilityId: string;
  config: RegistryFacilityConfig;
  hipNameHelp: FieldHelpContent;
  /** The page holds unsaved edits; services registration waits for a save. */
  dirty: boolean;
  busy: boolean;
  onChange: (next: Partial<RegistryFacilityConfig>) => void;
  onLinked: (config: RegistryFacilityConfig) => void;
  /** Register again under the bridge; `roles` changes what the facility is registered as. */
  onRegisterServices: (roles?: { is_hip?: boolean; is_hiu?: boolean }) => void;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState<FailureNoticeProps>();
  const [changing, setChanging] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [otpTxn, setOtpTxn] = useState("");
  const [otp, setOtp] = useState("");
  const [otpMessage, setOtpMessage] = useState("");

  const state = useQuery<HfrState>({
    queryKey: ["abdm", "facility", facilityId, "hfr"],
    queryFn: query(careApi.hfrOnboarding, {
      pathParams: { facilityId },
      silent: true,
    }),
    retry: false,
  });
  const link = useMutation<
    { config: RegistryFacilityConfig; registry: AbdmHfrFacility },
    unknown,
    string
  >({
    mutationFn: (id) =>
      mutate(careApi.hfrLink, { pathParams: { facilityId }, silent: true })({
        facility_id: id,
      }),
    onMutate: () => setError(undefined),
    onSuccess: (data) => {
      onLinked(data.config);
      setChanging(false);
    },
    onError: (e) => setError(noticeFromError(e, t("abdm_hfr_link_failed"))),
  });
  // care_abdm_be fills the programme `source` from its own settings: no code is typed here.
  const otpAction = useMutation<
    {
      transactionId?: string;
      message: string;
      status: string;
      config?: RegistryFacilityConfig;
    },
    unknown,
    "send" | "validate"
  >({
    mutationFn: (action) =>
      mutate(careApi.hfrOtp, { pathParams: { facilityId }, silent: true })({
        action,
        transaction_id: otpTxn,
        otp,
      }),
    onMutate: () => setError(undefined),
    onSuccess: (data, action) => {
      if (action === "send") {
        setOtpTxn(data.transactionId ?? "");
        setOtpMessage(data.message || t("abdm_reg_otp_sent"));
        return;
      }
      setOtpTxn("");
      setOtp("");
      setOtpMessage(t("abdm_reg_contact_verified_now"));
      if (data.config) onLinked(data.config);
    },
    onError: (e) => setError(noticeFromError(e, t("abdm_hfr_otp_failed"))),
  });
  const lifecycle = useMutation<
    RegistryFacilityConfig,
    unknown,
    "sync" | "deactivate"
  >({
    mutationFn: (action) =>
      mutate(
        action === "sync" ? careApi.facilitySync : careApi.facilityDeactivate,
        { pathParams: { facilityId }, silent: true },
      )({}),
    onMutate: () => setError(undefined),
    onSuccess: onLinked,
    onError: (e, action) =>
      setError(
        noticeFromError(
          e,
          t(
            action === "sync"
              ? "abdm_reg_sync_failed"
              : "abdm_reg_deactivate_failed",
          ),
        ),
      ),
  });

  const pending =
    busy || link.isPending || otpAction.isPending || lifecycle.isPending;
  const onboarding = state.data?.onboarding;
  const onboardingOpen =
    onboarding &&
    onboarding.status !== "submitted" &&
    onboarding.status !== "failed";
  const linked = Boolean(config.facility_id);
  const hipNameInvalid =
    Boolean(config.hip_name) && !HIP_NAME_RE.test(config.hip_name);
  // HFR registration needs a facility manager's HPR session; the wizard page gates itself.
  const isHip = config.is_hip ?? true;
  const isHiu = config.is_hiu ?? true;
  const inactive = config.status === "inactive";

  const finder = (
    <RegistryFinder
      idPrefix={`abdm-hfr-${facilityId}`}
      currentId={config.facility_id}
      busy={pending}
      pickLabel={t("abdm_hfr_link")}
      lookup={(id) =>
        query(careApi.hfrLookup, {
          pathParams: { facilityId },
          queryParams: { facility_id: id },
          silent: true,
        })({ signal: new AbortController().signal })
      }
      search={({ name, state: stateCode, ownership }) =>
        query(careApi.hfrSearch, {
          pathParams: { facilityId },
          queryParams: { name, state: stateCode, ownership },
          silent: true,
        })({ signal: new AbortController().signal })
      }
      radius={(args) =>
        mutate(careApi.hfrRadiusSearch, {
          pathParams: { facilityId },
          silent: true,
        })(args)
      }
      onPick={(record) => link.mutate(record.facilityId)}
    />
  );

  /*
   * A linked facility is an identity, so the card takes the inverted hero face (ADR-017
   * decision 7), the same as the care context, the HPR ID and the ABHA. The card still holds
   * controls, so the HIP name and the OTP block sit in a light panel: an input on the gradient is
   * hard to read. A facility with no registry record keeps the plain card.
   */
  return (
    <Card className={cn(linked && heroCard)}>
      {linked && <HeroLayers />}
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {linked ? (
            <HeroIcon className="size-7">
              <Building2 className="size-4 text-white" />
            </HeroIcon>
          ) : (
            <Building2 className="text-muted-foreground size-4" />
          )}
          <span className={cn(linked && "text-white")}>
            {t("abdm_hfr_title")}
          </span>
          <Badge
            variant={linked ? "success" : "neutral"}
            size="sm"
            className={cn("ml-auto", linked && heroBadge)}
          >
            {linked
              ? t("abdm_hfr_linked_badge")
              : t("abdm_hfr_not_linked_badge")}
          </Badge>
        </CardTitle>
        <CardDescription className={cn(linked && heroLead)}>
          {linked ? t("abdm_hfr_linked_intro") : t("abdm_hfr_intro")}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {!linked && finder}

        {linked && (
          <>
            <RegistryRecord
              inverted
              record={{
                ...(config.hfr ?? {}),
                facilityId: config.facility_id,
                facilityName: config.facility_name,
              }}
              action={
                <div className="flex flex-wrap items-center gap-3">
                  {config.hfr?.linked_at && (
                    <span className={cn("text-xs", heroMuted)}>
                      {t("abdm_hfr_linked_on", {
                        date: new Date(config.hfr.linked_at).toLocaleString(),
                        user: config.hfr.linked_by || "—",
                      })}
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={cn("ml-auto", heroGhost)}
                    disabled={pending}
                    onClick={() => setChanging((c) => !c)}
                  >
                    {changing ? t("abdm_close") : t("abdm_hfr_change_link")}
                  </Button>
                </div>
              }
            />
            {changing && (
              <div className={cn("grid gap-3", heroPanel)}>
                <p className="text-muted-foreground text-xs">
                  {t("abdm_hfr_change_link_help")}
                </p>
                {finder}
              </div>
            )}

            <div className={cn("grid gap-4 md:grid-cols-2", heroPanel)}>
              <div className="grid gap-1.5">
                <div className="flex min-h-5 items-center gap-1.5">
                  <Label htmlFor="abdm-hip_name">{t("abdm_hip_name")}</Label>
                  <FieldHelp {...hipNameHelp} />
                  <span className="text-muted-foreground ml-auto w-12 text-right font-mono text-xs tabular-nums">
                    {config.hip_name.length}/15
                  </span>
                </div>
                <Input
                  id="abdm-hip_name"
                  value={config.hip_name}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => onChange({ hip_name: e.target.value })}
                />
                <p className="text-muted-foreground min-h-4 text-xs">
                  {t("abdm_hip_name_help")}
                </p>
                <p className="text-destructive min-h-4 text-xs">
                  {hipNameInvalid ? t("abdm_hip_name_invalid") : "\u00A0"}
                </p>
              </div>
              <div className="grid gap-1.5">
                <Label>{t("abdm_hip_id_issued")}</Label>
                {config.hip_id ? (
                  <p className="font-mono text-sm">{config.hip_id}</p>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    {t("abdm_hip_id_pending")}
                  </p>
                )}
                <p className="text-muted-foreground text-xs">
                  {t("abdm_hip_id_help")}
                </p>
                {config.hiu_id && (
                  <p className="text-xs">
                    {t("abdm_reg_hiu_id")}:{" "}
                    <span className="font-mono">{config.hiu_id}</span>
                  </p>
                )}
              </div>
              <div className="grid gap-2 md:col-span-2">
                <span className="text-sm font-medium">
                  {t("abdm_reg_roles")}
                </span>
                <div className="flex flex-wrap gap-4">
                  {(
                    [
                      ["is_hip", isHip, "abdm_reg_role_hip"],
                      ["is_hiu", isHiu, "abdm_reg_role_hiu"],
                    ] as const
                  ).map(([key, on, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 text-sm"
                    >
                      <Checkbox
                        checked={on}
                        disabled={
                          pending ||
                          dirty ||
                          // At least 1 role: care_abdm_be refuses neither.
                          (on && (key === "is_hip" ? !isHiu : !isHip))
                        }
                        onCheckedChange={(value) =>
                          onRegisterServices({ [key]: Boolean(value) })
                        }
                      />
                      {t(label)}
                    </label>
                  ))}
                </div>
                <p className="text-muted-foreground text-xs">
                  {t("abdm_reg_roles_help")}
                </p>
              </div>
            </div>

            <details className={cn("text-sm", heroPanel)}>
              <summary className="cursor-pointer font-medium">
                {t("abdm_hfr_otp_title")}
              </summary>
              <div className="grid gap-2 pt-3">
                <p className="text-muted-foreground text-xs">
                  {t("abdm_reg_otp_help")}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <StatusLine
                    done={Boolean(config.contact_verified_at)}
                    label={t("abdm_reg_contact_verified")}
                    value={
                      config.contact_verified_at
                        ? new Date(config.contact_verified_at).toLocaleString()
                        : t("abdm_not_recorded")
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="ml-auto h-12 md:h-10"
                    disabled={pending}
                    onClick={() => otpAction.mutate("send")}
                  >
                    {otpTxn ? t("abdm_reg_otp_resend") : t("abdm_send_otp")}
                  </Button>
                </div>
                {otpTxn && (
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                    <OtpField
                      value={otp}
                      onChange={setOtp}
                      containerClassName="justify-start"
                      onEnter={() => otpAction.mutate("validate")}
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-12 md:h-10"
                      disabled={pending || otp.length < 4}
                      onClick={() => otpAction.mutate("validate")}
                    >
                      {t("abdm_verify")}
                    </Button>
                  </div>
                )}
                {otpMessage && <span className="text-xs">{otpMessage}</span>}
              </div>
            </details>
          </>
        )}

        {error && <FailureNotice {...error} />}
      </CardContent>
      <CardFooter
        className={cn(
          "flex flex-wrap items-center gap-3 border-t",
          linked && "border-white/15",
        )}
      >
        {linked ? (
          <>
            <div className="grid gap-1">
              <StatusLine
                inverted
                done={Boolean(config.hrp_registered_at)}
                label={t("abdm_hrp_registered_at")}
                value={
                  config.hrp_registered_at
                    ? new Date(config.hrp_registered_at).toLocaleString()
                    : t("abdm_not_recorded")
                }
              />
              <span className={cn("text-xs", heroMuted)}>
                {t("abdm_reg_status")}:{" "}
                <span className="text-white">
                  {t(`abdm_reg_status_${config.status || "pending"}`)}
                </span>
              </span>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {dirty && (
                <span className={cn("text-xs", heroMuted)}>
                  {t("abdm_save_before_register")}
                </span>
              )}
              <Button
                type="button"
                variant={config.hrp_registered_at ? "outline" : "secondary"}
                size="sm"
                className={config.hrp_registered_at ? heroGhost : heroSolid}
                disabled={
                  pending || dirty || hipNameInvalid || !config.hip_name
                }
                onClick={() =>
                  onRegisterServices(
                    inactive ? { is_hip: isHip, is_hiu: isHiu } : undefined,
                  )
                }
              >
                {inactive
                  ? t("abdm_reg_reactivate")
                  : t("abdm_register_hrp_service")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={heroGhost}
                disabled={pending}
                title={t("abdm_reg_sync_help")}
                onClick={() => lifecycle.mutate("sync")}
              >
                <RefreshCw
                  className={cn(
                    "size-4",
                    lifecycle.isPending &&
                      lifecycle.variables === "sync" &&
                      "animate-spin",
                  )}
                />
                {t("abdm_reg_sync")}
              </Button>
              {!inactive && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={heroGhost}
                  disabled={pending}
                  onClick={() => setDeactivating(true)}
                >
                  <Power className="size-4" />
                  {t("abdm_reg_deactivate")}
                </Button>
              )}
              <AlertDialog open={deactivating} onOpenChange={setDeactivating}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {t("abdm_reg_deactivate")}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("abdm_reg_deactivate_confirm")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("abdm_cancel")}</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      onClick={() => lifecycle.mutate("deactivate")}
                    >
                      {t("abdm_reg_deactivate")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-0.5 text-xs">
              <span className="text-muted-foreground">
                {t("abdm_hfr_register_hint")}
              </span>
              {onboarding && (
                <span>
                  {t("abdm_hfr_onboarding_status")}:{" "}
                  {t(`abdm_hfr_ob_${onboarding.status}`)}
                  {onboarding.trackingId &&
                    ` · ${t("abdm_hfr_tracking_id")} ${onboarding.trackingId}`}
                </span>
              )}
            </div>
            <Button
              type="button"
              className="ml-auto"
              size="sm"
              variant={onboardingOpen ? "default" : "outline"}
              onClick={() =>
                navigate(`/facility/${facilityId}/settings/abdm/hfr/register`)
              }
            >
              <Building2 className="size-4" />
              {onboardingOpen
                ? t("abdm_hfr_continue_onboarding")
                : t("abdm_hfr_register")}
            </Button>
          </>
        )}
      </CardFooter>
    </Card>
  );
}
