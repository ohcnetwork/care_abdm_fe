import { formatAbhaNumber, relayMessage } from "@/components/abdm/abha-wizard";
import { heroGhost } from "@/components/abdm/hero";
import { OtpField, ResendTimer } from "@/components/abdm/otp-field";
import ProfilePhotoPicker, {
  type PhotoChoice,
} from "@/components/abdm/profile-photo-picker";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";
import {
  type BeAbhaSession,
  abhaAccountRoutes,
  abhaFileUrl,
} from "@/lib/api/identity";
import type { PatientAbhaStatus } from "@/lib/careApi";
import { mutate, query } from "@/lib/request";
import { useAuthedFile } from "@/hooks/use-authed-file";
import { cn } from "@/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Baby,
  BadgeCheck,
  Gift,
  MoreHorizontal,
  PencilLine,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Unlink,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/**
 * What care_abdm_be lets the desk do with a linked ABHA beyond the upstream panel: refresh the
 * profile, show the QR, update name/DOB/gender, change the mobile and redo KYC (both by OTP),
 * child ABHA and benefits (NHA-approved programmes only), and unlink. Each needs the ABHA's
 * user session on the server; when it has lapsed the server says so and the desk logs in again.
 */
export type AbhaAction =
  "qr" | "profile" | "mobile" | "kyc" | "children" | "benefits" | "unlink";

export default function AbhaAccountActions({
  patientId,
  status,
  canWrite,
  onRelogin,
  open,
  setOpen,
  gone,
  onGoneUnlinked,
}: {
  patientId: string;
  status: PatientAbhaStatus;
  canWrite: boolean;
  /** The open dialog; held by the panel, which opens "unlink" when ABDM has no such ABHA. */
  open: AbhaAction | null;
  setOpen: (action: AbhaAction | null) => void;
  /** ABDM answered that this ABHA does not exist: it can only be unlinked, without an OTP. */
  gone: boolean;
  /** That ABHA is unlinked: the panel opens the login for the patient's current one. */
  onGoneUnlinked: () => void;
  /** Opens the login journey for this ABHA (its session lapsed). */
  onRelogin: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const abhaId = status.id!;
  const pathParams = { abhaId };

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["abdm", "patient", patientId] });
    qc.invalidateQueries({ queryKey: ["patient", patientId] });
  };

  const refresh = useMutation({
    mutationFn: mutate(abhaAccountRoutes.refreshProfile, {
      pathParams,
      silent: true,
    }),
    onSuccess: () => {
      refreshAll();
      toast.success(t("abdm_profile_refreshed"));
    },
    onError: (e) => toast.error(relayMessage(e, t("abdm_error_generic"))),
  });

  const close = () => setOpen(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="outline"
              className={heroGhost}
              aria-label={t("abdm_more_actions")}
            />
          }
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuItem
            disabled={refresh.isPending}
            onClick={() => refresh.mutate(undefined)}
          >
            <RefreshCw /> {t("abdm_refresh_profile")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setOpen("qr")}>
            <QrCode /> {t("abdm_abha_qr")}
          </DropdownMenuItem>
          {canWrite && (
            <>
              <DropdownMenuSeparator />
              {/* A label must sit inside a group: base-ui throws "MenuGroupContext is missing"
                  otherwise, and the error boundary hides the whole ABHA card. */}
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t("abdm_update_abha")}</DropdownMenuLabel>
                {/* Offered only when the server allows it: ABDM documents the update for a Child
                    ABHA only, so for an adult it is refused unless the deployment turns it on. An
                    adult's details change by re-KYC (below) instead. */}
                {status.profile_update_allowed && (
                  <DropdownMenuItem onClick={() => setOpen("profile")}>
                    <PencilLine /> {t("abdm_update_profile")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => setOpen("mobile")}>
                  <Smartphone /> {t("abdm_change_mobile")}
                </DropdownMenuItem>
                {!status.kyc_verified && (
                  <DropdownMenuItem onClick={() => setOpen("kyc")}>
                    <BadgeCheck /> {t("abdm_rekyc")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t("abdm_programmes")}</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => setOpen("children")}>
                  <Baby /> {t("abdm_child_abha")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setOpen("benefits")}>
                  <Gift /> {t("abdm_benefits")}
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive"
                onClick={() => setOpen("unlink")}
              >
                <Unlink /> {t("abdm_unlink_abha")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {open === "qr" && <QrDialog abhaId={abhaId} onClose={close} />}
      {open === "profile" && (
        <ProfileDialog
          abhaId={abhaId}
          status={status}
          onClose={close}
          onDone={refreshAll}
          onRelogin={onRelogin}
        />
      )}
      {(open === "mobile" || open === "kyc") && (
        <OtpChangeDialog
          kind={open}
          abhaId={abhaId}
          onClose={close}
          onDone={refreshAll}
          onRelogin={onRelogin}
        />
      )}
      {open === "children" && (
        <ChildrenDialog abhaId={abhaId} onClose={close} onRelogin={onRelogin} />
      )}
      {open === "benefits" && (
        <BenefitsDialog abhaNumber={status.abha_number ?? ""} onClose={close} />
      )}
      {open === "unlink" && (
        <UnlinkDialog
          // A new dialog when ABDM's answer arrives, so the earlier refusal is not left on it.
          key={String(gone)}
          abhaId={abhaId}
          status={status}
          gone={gone}
          onClose={close}
          onDone={() => {
            refreshAll();
            if (gone) onGoneUnlinked();
          }}
          onRelogin={onRelogin}
        />
      )}
    </>
  );
}

/** A lapsed X-token: the server asks for a new login (care_abdm_be `session_expired`-like codes). */
function needsLogin(error: unknown) {
  const code = (error as { cause?: { code?: string } })?.cause?.code ?? "";
  // `fresh_verification_required`: an account change needs the person present again (S2).
  return /token|session|login|unauthor|verification/i.test(code);
}

function ErrorLine({
  error,
  onRelogin,
}: {
  error: unknown;
  onRelogin?: () => void;
}) {
  const { t } = useTranslation();
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>{relayMessage(error, t("abdm_error_generic"))}</span>
        {onRelogin && needsLogin(error) && (
          <Button type="button" size="xs" variant="outline" onClick={onRelogin}>
            {t("abdm_login_again")}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

function QrDialog({
  abhaId,
  onClose,
}: {
  abhaId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { file, error } = useAuthedFile(abhaFileUrl(abhaId, "qr_code"));
  const src = file?.src;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("abdm_abha_qr")}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-56 items-center justify-center">
          {error ? (
            <p className="text-destructive text-sm">{error}</p>
          ) : src ? (
            <img src={src} alt={t("abdm_abha_qr")} className="max-h-72" />
          ) : (
            <Skeleton className="size-56" />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const GENDERS = ["M", "F", "O", "T"] as const;

function ProfileDialog({
  abhaId,
  status,
  onClose,
  onDone,
  onRelogin,
}: {
  abhaId: string;
  status: PatientAbhaStatus;
  onClose: () => void;
  onDone: () => void;
  onRelogin: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(status.profile?.name ?? "");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState(status.profile?.gender ?? "");
  const [photo, setPhoto] = useState<PhotoChoice>({ mode: "keep" });
  const save = useMutation({
    mutationFn: mutate(abhaAccountRoutes.updateProfile, {
      pathParams: { abhaId },
      silent: true,
    }),
    onSuccess: () => {
      onDone();
      toast.success(t("abdm_profile_updated"));
      onClose();
    },
  });
  const changed =
    (name.trim() && name.trim() !== status.profile?.name) ||
    !!dob ||
    (gender && gender !== status.profile?.gender) ||
    photo.mode === "new";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("abdm_update_profile")}</DialogTitle>
          <DialogDescription>{t("abdm_update_profile_help")}</DialogDescription>
        </DialogHeader>
        {/* The change is approved by the ABHA holder: an OTP verification of this ABHA in a desk
            session that has not lapsed (care_abdm_be `authorize_account_change`). Without one, the
            form is not shown; the OTP login comes first. */}
        {!status.verified_session ? (
          <div className="grid gap-3">
            <p className="text-sm">{t("abdm_update_profile_verify_first")}</p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("abdm_cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  onClose();
                  onRelogin();
                }}
              >
                {t("abdm_verify_with_otp")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="abdm-p-name">{t("abdm_name")}</Label>
                <Input
                  id="abdm-p-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="abdm-p-dob">{t("abdm_date_of_birth")}</Label>
                <Input
                  id="abdm-p-dob"
                  type="date"
                  value={dob}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setDob(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>{t("abdm_gender")}</Label>
                <div className="flex flex-wrap gap-1">
                  {GENDERS.map((g) => (
                    <Button
                      key={g}
                      type="button"
                      size="xs"
                      variant={gender === g ? "default" : "outline"}
                      onClick={() => setGender(g)}
                    >
                      {t(`abdm_gender_${g}`)}
                    </Button>
                  ))}
                </div>
              </div>
              <ProfilePhotoPicker value={photo} onChange={setPhoto} />
              <ErrorLine error={save.error} onRelogin={onRelogin} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("abdm_cancel")}
              </Button>
              <Button
                type="button"
                disabled={!changed || save.isPending}
                onClick={() =>
                  save.mutate({
                    name:
                      name.trim() && name.trim() !== status.profile?.name
                        ? name.trim()
                        : undefined,
                    date_of_birth: dob || undefined,
                    gender:
                      gender && gender !== status.profile?.gender
                        ? gender
                        : undefined,
                    profile_photo:
                      photo.mode === "new" ? photo.base64 : undefined,
                    keep_photo: photo.mode === "keep",
                  })
                }
              >
                {t("abdm_save")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Mobile change (OTP to the new number) or Re-KYC (Aadhaar OTP): request, then verify. */
function OtpChangeDialog({
  kind,
  abhaId,
  onClose,
  onDone,
  onRelogin,
}: {
  kind: "mobile" | "kyc";
  abhaId: string;
  onClose: () => void;
  onDone: () => void;
  onRelogin: () => void;
}) {
  const { t } = useTranslation();
  const pathParams = { abhaId };
  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [session, setSession] = useState<string>();
  const [info, setInfo] = useState<string>();
  const [resendState, setResendState] = useState<{
    count: number;
    availableAt: string | null;
  }>({ count: 0, availableAt: null });

  const request = useMutation({
    mutationFn: (body: { mobile?: string }) =>
      kind === "mobile"
        ? mutate(abhaAccountRoutes.changeMobileOtp, {
            pathParams,
            silent: true,
          })({ mobile: body.mobile ?? "" })
        : mutate(abhaAccountRoutes.kycOtp, { pathParams, silent: true })(
            undefined,
          ),
    onSuccess: (s) => {
      setSession(s.id);
      setInfo(s.message ?? undefined);
      setOtp("");
      setResendState({
        count: s.resend_count ?? 0,
        availableAt: s.resend_available_at ?? null,
      });
    },
  });
  // Resend reuses the first send's txnId, at most twice, 60 s apart (care_abdm_be enforces it).
  const resend = useMutation({
    mutationFn: mutate(abhaAccountRoutes.resendAccountOtp, {
      pathParams,
      silent: true,
    }),
    onSuccess: (s: BeAbhaSession) => {
      setInfo(s.message ?? undefined);
      setOtp("");
      setResendState({
        count: s.resend_count ?? 0,
        availableAt: s.resend_available_at ?? null,
      });
    },
  });
  const verify = useMutation({
    mutationFn: mutate(
      kind === "mobile"
        ? abhaAccountRoutes.changeMobileVerify
        : abhaAccountRoutes.kycVerify,
      { pathParams, silent: true },
    ),
    onSuccess: () => {
      onDone();
      toast.success(
        t(kind === "mobile" ? "abdm_mobile_changed" : "abdm_kyc_done"),
      );
      onClose();
    },
  });
  const send = () => request.mutate({ mobile });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t(kind === "mobile" ? "abdm_change_mobile" : "abdm_rekyc")}
          </DialogTitle>
          <DialogDescription>
            {t(
              kind === "mobile" ? "abdm_change_mobile_help" : "abdm_rekyc_help",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {!session ? (
            kind === "mobile" && (
              <div className="grid gap-1.5">
                <Label htmlFor="abdm-new-mobile">{t("abdm_new_mobile")}</Label>
                <Input
                  id="abdm-new-mobile"
                  inputMode="numeric"
                  maxLength={10}
                  autoFocus
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
                />
              </div>
            )
          ) : (
            <div className="grid gap-2">
              {info && <p className="text-muted-foreground text-sm">{info}</p>}
              <OtpField
                value={otp}
                onChange={setOtp}
                autoFocus
                onEnter={() => verify.mutate({ session, otp })}
              />
              <ResendTimer
                resetKey={session}
                disabled={request.isPending || resend.isPending}
                limit={2}
                used={resendState.count}
                availableAt={resendState.availableAt}
                onResend={() => resend.mutate({ session })}
              />
            </div>
          )}
          <ErrorLine
            error={request.error ?? resend.error ?? verify.error}
            onRelogin={onRelogin}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("abdm_cancel")}
          </Button>
          {!session ? (
            <Button
              type="button"
              disabled={
                request.isPending || (kind === "mobile" && mobile.length !== 10)
              }
              onClick={send}
            >
              {t("abdm_send_otp")}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={otp.length < 6 || verify.isPending}
              onClick={() => verify.mutate({ session, otp })}
            >
              {t("abdm_verify")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChildrenDialog({
  abhaId,
  onClose,
  onRelogin,
}: {
  abhaId: string;
  onClose: () => void;
  onRelogin: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const key = ["abdm", "abha-children", abhaId];
  const list = useQuery({
    queryKey: key,
    queryFn: query(abhaAccountRoutes.children, {
      pathParams: { abhaId },
      silent: true,
    }),
    retry: false,
  });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [consent, setConsent] = useState(false);
  const create = useMutation({
    mutationFn: mutate(abhaAccountRoutes.createChild, { silent: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key });
      setAdding(false);
      setName("");
      setDob("");
      setGender("");
      setConsent(false);
      toast.success(t("abdm_child_created"));
    },
  });
  const rows = list.data?.results ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("abdm_child_abha")}</DialogTitle>
          <DialogDescription>{t("abdm_child_abha_help")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {list.isLoading && <Skeleton className="h-14 w-full" />}
          <ErrorLine error={list.error} onRelogin={onRelogin} />
          {list.isSuccess && rows.length === 0 && !adding && (
            <p className="text-muted-foreground text-sm">
              {t("abdm_no_children")}
            </p>
          )}
          {rows.map((c) => (
            <div
              key={c.abha_number ?? c.abha_address ?? c.name}
              className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm"
            >
              <div className="min-w-0">
                <div className="font-semibold">{c.name}</div>
                <div className="text-muted-foreground font-mono text-xs">
                  {formatAbhaNumber(c.abha_number ?? undefined)}
                  {c.abha_address && ` · ${c.abha_address}`}
                </div>
              </div>
              {c.kyc_verified && (
                <Badge variant="success" size="sm">
                  <ShieldCheck /> {t("abdm_kyc_verified")}
                </Badge>
              )}
            </div>
          ))}
          {adding && (
            <div className="grid gap-3 rounded-lg border p-3">
              <div className="grid gap-1.5">
                <Label htmlFor="abdm-c-name">{t("abdm_name")}</Label>
                <Input
                  id="abdm-c-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="abdm-c-dob">{t("abdm_date_of_birth")}</Label>
                  <Input
                    id="abdm-c-dob"
                    type="date"
                    value={dob}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setDob(e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>{t("abdm_gender")}</Label>
                  <div className="flex gap-1">
                    {(["M", "F", "O"] as const).map((g) => (
                      <Button
                        key={g}
                        type="button"
                        size="xs"
                        variant={gender === g ? "default" : "outline"}
                        onClick={() => setGender(g)}
                      >
                        {t(`abdm_gender_${g}`)}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={consent}
                  onCheckedChange={(v) => setConsent(v === true)}
                />
                <span>{t("abdm_parent_consent")}</span>
              </label>
              <ErrorLine error={create.error} onRelogin={onRelogin} />
            </div>
          )}
        </div>
        <DialogFooter>
          {adding ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAdding(false)}
              >
                {t("abdm_cancel")}
              </Button>
              <Button
                type="button"
                disabled={
                  !name.trim() ||
                  !dob ||
                  !gender ||
                  !consent ||
                  create.isPending
                }
                onClick={() =>
                  create.mutate({
                    parent: abhaId,
                    name: name.trim(),
                    date_of_birth: dob,
                    gender,
                    parent_consent: consent,
                  })
                }
              >
                {t("abdm_create_child_abha")}
              </Button>
            </>
          ) : (
            <Button type="button" onClick={() => setAdding(true)}>
              <Baby /> {t("abdm_add_child")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BenefitsDialog({
  abhaNumber,
  onClose,
}: {
  abhaNumber: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const list = useQuery({
    queryKey: ["abdm", "abha-benefits", abhaNumber],
    queryFn: query(abhaAccountRoutes.benefits, {
      pathParams: { abhaNumber },
      silent: true,
    }),
    retry: false,
    enabled: !!abhaNumber,
  });
  // ABDM documents no shape for benefits; list what came back.
  const data = list.data as Record<string, unknown> | unknown[] | undefined;
  const rows: Record<string, unknown>[] = Array.isArray(data)
    ? (data as Record<string, unknown>[])
    : Array.isArray((data as Record<string, unknown>)?.benefits)
      ? ((data as Record<string, unknown>).benefits as Record<
          string,
          unknown
        >[])
      : data
        ? [data as Record<string, unknown>]
        : [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("abdm_benefits")}</DialogTitle>
          <DialogDescription>{t("abdm_benefits_help")}</DialogDescription>
        </DialogHeader>
        {list.isLoading && <Skeleton className="h-14 w-full" />}
        <ErrorLine error={list.error} />
        {list.isSuccess && rows.length === 0 && (
          <p className="text-muted-foreground text-sm">
            {t("abdm_no_benefits")}
          </p>
        )}
        <div className="grid gap-2">
          {rows.map((r, i) => (
            <dl
              key={i}
              className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border p-3 text-sm"
            >
              {Object.entries(r)
                .filter(([, v]) => v !== null && typeof v !== "object")
                .map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="font-mono break-all">{String(v)}</dd>
                  </div>
                ))}
            </dl>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function UnlinkDialog({
  abhaId,
  status,
  gone,
  onClose,
  onDone,
  onRelogin,
}: {
  abhaId: string;
  status: PatientAbhaStatus;
  gone: boolean;
  onClose: () => void;
  onDone: () => void;
  onRelogin: () => void;
}) {
  const { t } = useTranslation();
  const unlink = useMutation({
    mutationFn: mutate(abhaAccountRoutes.unlinkPatient, {
      pathParams: { abhaId },
      silent: true,
    }),
    onSuccess: () => {
      onDone();
      toast.success(t("abdm_abha_unlinked"));
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("abdm_unlink_abha")}</DialogTitle>
          <DialogDescription>
            {t(gone ? "abdm_unlink_gone_help" : "abdm_unlink_abha_help", {
              abha: formatAbhaNumber(status.abha_number ?? undefined),
            })}
          </DialogDescription>
        </DialogHeader>
        <ErrorLine error={unlink.error} onRelogin={onRelogin} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("abdm_cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={unlink.isPending}
            className={cn(unlink.isPending && "opacity-70")}
            onClick={() => unlink.mutate(undefined)}
          >
            <Unlink /> {t("abdm_unlink")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
