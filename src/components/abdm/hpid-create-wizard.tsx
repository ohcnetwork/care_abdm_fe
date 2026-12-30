import {
  embeddedCard,
  errorMessage,
  hprQueryKey,
  memberHpidQueryKey,
  useMaster,
} from "@/components/abdm/nhpr-shared";
import { hpidProblems } from "@/components/abdm/hpid-rules";
import MasterSelect from "@/components/abdm/master-select";
import {
  HPID_CONSENT,
  HPID_CONSENT_VERSION,
  type HpidConsentLanguage,
} from "@/components/abdm/hpid-consent-text";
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
import { Checkbox } from "@/components/ui/checkbox";
import NhprField from "@/components/abdm/nhpr-field";
import { OtpField, ResendTimer } from "@/components/abdm/otp-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/hooks/use-translation";
import careApi from "@/lib/careApi";
import type { HprState } from "@/lib/api/registry";
import { mutate } from "@/lib/request";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { ExternalLink, IdCard, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

const RESEND_LIMIT = 2;
const plain = (name: string) => name.toLowerCase().replace(/[^a-z]/g, "");

/** The registry's code for a state or district named on Aadhaar; empty when the names differ. */
function useAadhaarCode(
  kind: string,
  name: string | undefined,
  params: Record<string, string>,
  enabled: boolean,
) {
  const rows = useMaster(kind, params, Boolean(name) && enabled);
  if (!name) return "";
  return (
    rows.data?.results.find((row) => plain(row.name) === plain(name))?.code ??
    ""
  );
}

/** An HPR ID holds a place's LGD code (Kerala is 32), while the lists are keyed by their own ids (16). */
function useLgdCode(
  kind: string,
  code: string,
  params: Record<string, string>,
  enabled: boolean,
) {
  const rows = useMaster(kind, params, enabled && Boolean(code));
  return rows.data?.results.find((row) => row.code === code)?.lgd ?? "";
}

/**
 * HPID creation (ADR-015, M4 journey 1). The plug never sees the Aadhaar number or its OTP: the
 * person completes them on the NHPR page the link opens. This card polls `isAuthenticated` every
 * 5 s while the link is live (5 minutes), then walks mobile match -> OTP -> username -> create.
 * The mobile number, the OTP and the password are encrypted by the plug with the NHPR certificate.
 */

type Action =
  | "start"
  | "poll"
  | "mobile"
  | "mobile-verify"
  | "suggestions"
  | "finish"
  | "cancel";

export default function HpidCreateWizard({
  state,
  embedded,
  onDone,
  member,
}: {
  state: HprState;
  /**
   * Create the HPR ID for this facility member instead of the caller (facility admins). The member
   * is present and completes the Aadhaar OTP; the journey is held apart from the caller's own.
   */
  member?: { userId: string };
  /** True when a sheet holds this wizard: the sheet header carries the title (ADR-017). */
  embedded?: boolean;
  /** The sheet closes itself when the registry gives the HPR ID (ADR-017). */
  onDone?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const stateKey = member ? memberHpidQueryKey(member.userId) : hprQueryKey;
  const txn = state.transaction;
  const [error, setError] = useState<string>();
  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [found, setFound] = useState<{ hprId: string; loggedIn: boolean }>();
  const [category, setCategory] = useState("");
  const [subCategory, setSubCategory] = useState("");
  const [pickedState, setPickedState] = useState("");
  const [pickedDistrict, setPickedDistrict] = useState("");
  const [role, setRole] = useState(1);
  const [language, setLanguage] = useState<HpidConsentLanguage>(
    i18n.language?.startsWith("hi") ? "hi" : "en",
  );
  const [agreed, setAgreed] = useState(false);

  const actKey = ["abdm", "hpid", "act", ...stateKey];
  const act = useMutation<
    HprState,
    unknown,
    { action: Action; body?: Record<string, unknown> }
  >({
    mutationKey: actKey,
    mutationFn: ({ action, body }) =>
      member
        ? mutate(careApi.hpidCreateForMember, {
            pathParams: { action, userId: member.userId },
            silent: true,
          })(body ?? {})
        : mutate(careApi.hpidCreate, { pathParams: { action }, silent: true })(
            body ?? {},
          ),
    onMutate: () => setError(undefined),
    onSuccess: (next, { action }) => {
      qc.setQueryData(stateKey, next);
      // One agreement covers one Aadhaar page: if the session expires, the consent is asked again.
      if (action === "start") setAgreed(false);
      if (next.foundExisting && next.profile)
        setFound({
          hprId: next.profile.hprId || next.profile.hprIdNumber,
          loggedIn: next.session.active,
        });
      else if (next.profile) onDone?.();
    },
    onError: (e) => {
      // care_abdm_be answers the error alone; read the state back (an expired journey drops out).
      qc.invalidateQueries({ queryKey: stateKey });
      setError(errorMessage(e, t("abdm_hpid_failed")));
    },
  });
  const busy = act.isPending;

  // Poll while the Aadhaar link is live and the person has not finished it yet.
  const linkLive = Boolean(
    txn &&
    txn.status === "link_created" &&
    txn.linkExpiresAt &&
    new Date(txn.linkExpiresAt).getTime() > Date.now(),
  );
  // The pending check reads the client, not this render's `act`: a stale `isPending` let polls
  // pile up behind a slow answer.
  useEffect(() => {
    if (!linkLive) return;
    const id = window.setInterval(() => {
      if (!qc.isMutating({ mutationKey: actKey }))
        act.mutate({ action: "poll" });
    }, 5000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkLive, txn?.id]);

  const details = Object.entries(txn?.details ?? {});

  // Aadhaar gives the state and district by name. They are locked once the registry's list has them.
  const atForm = txn?.status === "mobile_verified";
  const aadhaarState = useAadhaarCode(
    "hpr-states",
    txn?.details.state,
    {},
    atForm,
  );
  const stateCode = aadhaarState || pickedState;
  const aadhaarDistrict = useAadhaarCode(
    "hpr-districts",
    txn?.details.district,
    { state: stateCode },
    atForm && Boolean(aadhaarState),
  );
  const districtCode = aadhaarDistrict || pickedDistrict;
  const stateLgd = useLgdCode("hpr-states", stateCode, {}, atForm);
  const districtLgd = useLgdCode(
    "hpr-districts",
    districtCode,
    { state: stateCode },
    atForm,
  );
  const problems = hpidProblems({ username, email, password, confirm });

  if (found) {
    return (
      <Card className={cn(embedded && embeddedCard.card)}>
        <CardContent
          className={cn("grid gap-3", embedded && embeddedCard.padding)}
        >
          <Alert>
            <AlertDescription>
              {t("abdm_hpid_found", { id: found.hprId })}
            </AlertDescription>
          </Alert>
          <p className="text-sm">
            {t(
              member
                ? "abdm_hpid_found_member"
                : found.loggedIn
                  ? "abdm_hpid_found_logged_in"
                  : "abdm_hpid_found_log_in",
            )}
          </p>
          <Button
            type="button"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              setFound(undefined);
              onDone?.();
            }}
          >
            {t("abdm_hpid_found_continue")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!txn) {
    const consent = HPID_CONSENT[language];
    return (
      <Card className={cn(embedded && embeddedCard.card)}>
        {!embedded && (
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IdCard className="text-muted-foreground size-4" />{" "}
              {t("abdm_hpid_create_title")}
            </CardTitle>
            <CardDescription>{t("abdm_hpid_create_intro")}</CardDescription>
          </CardHeader>
        )}
        <CardContent
          className={cn("grid gap-3", embedded && embeddedCard.padding)}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold" lang={language}>
              {consent.title}
            </span>
            <div
              role="group"
              aria-label={t("abdm_hpid_consent_language")}
              className="flex gap-1"
            >
              {(Object.keys(HPID_CONSENT) as HpidConsentLanguage[]).map((l) => (
                <Button
                  key={l}
                  type="button"
                  size="sm"
                  variant={l === language ? "default" : "outline"}
                  aria-pressed={l === language}
                  disabled={busy}
                  onClick={() => {
                    // The agreement is to the text on screen: another language is agreed to anew.
                    if (l !== language) setAgreed(false);
                    setLanguage(l);
                  }}
                >
                  <span lang={l}>{HPID_CONSENT[l].name}</span>
                </Button>
              ))}
            </div>
          </div>
          <div
            className="bg-muted/40 text-muted-foreground grid max-h-60 gap-2 overflow-y-auto rounded-md border p-2.5 text-xs leading-relaxed"
            tabIndex={0}
            lang={language}
          >
            {consent.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
          {member && (
            <p className="text-muted-foreground text-xs">
              {t("abdm_hpid_consent_member")}
            </p>
          )}
          <label
            htmlFor="abdm-hpid-consent"
            className="flex cursor-pointer items-center gap-2.5 text-sm font-medium"
          >
            <Checkbox
              id="abdm-hpid-consent"
              checked={agreed}
              disabled={busy}
              onCheckedChange={(v) => setAgreed(v === true)}
            />
            <span lang={language}>{consent.agree}</span>
          </label>
        </CardContent>
        <CardFooter
          className={cn(
            "border-t",
            embedded && `${embeddedCard.padding} border-t-0`,
          )}
        >
          <Button
            type="button"
            size="sm"
            disabled={busy || !agreed}
            onClick={() =>
              act.mutate({
                action: "start",
                body: {
                  consent: {
                    version: HPID_CONSENT_VERSION,
                    language,
                    accepted: agreed,
                  },
                },
              })
            }
          >
            {busy && <Loader2 className="size-4 animate-spin" />}{" "}
            {t("abdm_hpid_start")}
          </Button>
          {error && (
            <span className="text-destructive ml-3 text-xs">{error}</span>
          )}
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className={cn(embedded && embeddedCard.card)}>
      {!embedded && (
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <IdCard className="text-muted-foreground size-4" />{" "}
            {t("abdm_hpid_create_title")}
            <Badge variant="warning" size="sm" className="ml-auto">
              {t(`abdm_hpid_status_${txn.status}`)}
            </Badge>
          </CardTitle>
          <CardDescription>{t("abdm_hpid_create_intro")}</CardDescription>
        </CardHeader>
      )}
      <CardContent
        className={cn("grid gap-4 text-sm", embedded && embeddedCard.padding)}
      >
        {embedded && (
          <div className="flex">
            <Badge variant="warning" size="sm" className="ml-auto">
              {t(`abdm_hpid_status_${txn.status}`)}
            </Badge>
          </div>
        )}
        {txn.status === "link_created" && (
          <div className="grid gap-2">
            <p>{t("abdm_hpid_link_help")}</p>
            {txn.aadhaarUrl ? (
              <a
                href={txn.aadhaarUrl}
                target="_blank"
                rel="noreferrer"
                className="text-primary inline-flex items-center gap-1 underline-offset-2 hover:underline"
              >
                <ExternalLink className="size-4" /> {t("abdm_hpid_open_link")}
              </a>
            ) : (
              <Alert variant="warning">
                <AlertDescription>{t("abdm_hpid_no_url")}</AlertDescription>
              </Alert>
            )}
            <span className="text-muted-foreground text-xs">
              {linkLive ? t("abdm_hpid_polling") : t("abdm_hpid_link_expired")}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => act.mutate({ action: "poll" })}
              >
                <RefreshCw className="size-4" /> {t("abdm_hpid_check")}
              </Button>
              {!linkLive && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    // A new link starts Aadhaar again, so the consent is asked again first.
                    setAgreed(false);
                    act.mutate({ action: "cancel" });
                  }}
                >
                  {t("abdm_hpid_new_link")}
                </Button>
              )}
            </div>
          </div>
        )}

        {details.length > 0 && (
          <div className="grid gap-1 rounded-md border p-3 sm:grid-cols-[10rem_1fr]">
            {details.map(([k, v]) => (
              <span key={k} className="contents">
                <span className="text-muted-foreground text-xs">
                  {t(`abdm_hpid_detail_${k}`)}
                </span>
                <span className="text-xs">{String(v)}</span>
              </span>
            ))}
          </div>
        )}

        {txn.status === "aadhaar_verified" && (
          <div className="grid gap-3">
            <p>{t("abdm_hpid_mobile_help")}</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <Input
                inputMode="tel"
                placeholder={t("abdm_hpid_mobile")}
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
              <Button
                type="button"
                size="sm"
                className="h-12 md:h-10"
                disabled={busy || mobile.replace(/\D/g, "").length < 10}
                onClick={() =>
                  act.mutate({ action: "mobile", body: { mobile } })
                }
              >
                {busy && <Loader2 className="size-4 animate-spin" />}{" "}
                {t("abdm_hpid_check_mobile")}
              </Button>
            </div>
            {txn.otpSentAt && (
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <OtpField
                  value={otp}
                  onChange={setOtp}
                  containerClassName="justify-start"
                  onEnter={() =>
                    act.mutate({ action: "mobile-verify", body: { otp } })
                  }
                />
                <Button
                  type="button"
                  size="sm"
                  className="h-12 md:h-10"
                  disabled={busy || otp.length < 4}
                  onClick={() =>
                    act.mutate({ action: "mobile-verify", body: { otp } })
                  }
                >
                  {t("abdm_verify")}
                </Button>
                <div className="justify-self-start">
                  <ResendTimer
                    resetKey={txn.id}
                    limit={RESEND_LIMIT}
                    used={txn.resendCount}
                    availableAt={txn.resendAvailableAt}
                    disabled={busy}
                    onResend={() => {
                      setOtp("");
                      act.mutate({ action: "mobile" });
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {txn.status === "mobile_verified" && (
          <div className="grid gap-3">
            <p>{t("abdm_hpid_finish_help")}</p>
            <NhprField
              labelKey="abdm_hpid_username"
              htmlFor="hpid-username"
              error={problems.username && t(problems.username)}
            >
              <div className="flex gap-2">
                <Input
                  id="hpid-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="name.surname"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-12 shrink-0 md:h-10"
                  disabled={busy}
                  onClick={() => act.mutate({ action: "suggestions" })}
                >
                  {t("abdm_hpid_suggest")}
                </Button>
              </div>
              {txn.suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {txn.suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="bg-muted rounded px-2 py-0.5 text-xs"
                      onClick={() => setUsername(s.replace(/@.*$/, ""))}
                    >
                      {s.replace(/@.*$/, "")}@hpr.abdm
                    </button>
                  ))}
                </div>
              )}
            </NhprField>
            <div className="grid gap-3 sm:grid-cols-2">
              <NhprField
                labelKey="abdm_hfr_email"
                htmlFor="hpid-email"
                className="grid gap-1.5 sm:col-span-2"
                error={problems.email && t(problems.email)}
              >
                <Input
                  id="hpid-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </NhprField>
              <NhprField
                labelKey="abdm_hpid_password"
                htmlFor="hpid-password"
                error={problems.password && t(problems.password)}
              >
                <Input
                  id="hpid-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </NhprField>
              <NhprField
                labelKey="abdm_hpid_password_confirm"
                htmlFor="hpid-password-confirm"
                error={problems.confirm && t(problems.confirm)}
              >
                <Input
                  id="hpid-password-confirm"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                />
              </NhprField>
              <NhprField labelKey="abdm_hpid_category" htmlFor="hpid-category">
                <MasterSelect
                  id="hpid-category"
                  kind="hpr-categories"
                  params={{ role: String(role) }}
                  value={category}
                  onChange={(v) => {
                    setCategory(v);
                    setSubCategory("");
                  }}
                />
              </NhprField>
              <NhprField
                labelKey="abdm_hpid_subcategory"
                htmlFor="hpid-subcategory"
              >
                <MasterSelect
                  id="hpid-subcategory"
                  kind="hpr-subcategories"
                  params={{ category, role: String(role) }}
                  enabled={Boolean(category)}
                  value={subCategory}
                  onChange={setSubCategory}
                />
              </NhprField>
              <NhprField labelKey="abdm_hfr_state" htmlFor="hpid-state">
                <MasterSelect
                  id="hpid-state"
                  kind="hpr-states"
                  value={stateCode}
                  disabled={Boolean(aadhaarState)}
                  onChange={(v) => {
                    setPickedState(v);
                    setPickedDistrict("");
                  }}
                />
              </NhprField>
              <NhprField labelKey="abdm_hfr_district" htmlFor="hpid-district">
                <MasterSelect
                  id="hpid-district"
                  kind="hpr-districts"
                  params={{ state: stateCode }}
                  enabled={Boolean(stateCode)}
                  value={districtCode}
                  disabled={Boolean(aadhaarDistrict)}
                  onChange={setPickedDistrict}
                />
              </NhprField>
              <NhprField labelKey="abdm_hpid_role" htmlFor="hpid-role">
                <Select
                  value={String(role)}
                  onValueChange={(v) => {
                    setRole(Number(v));
                    setCategory("");
                    setSubCategory("");
                  }}
                >
                  <SelectTrigger id="hpid-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {state.roles.map((r) => (
                      <SelectItem key={r.code} value={String(r.code)}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </NhprField>
            </div>
          </div>
        )}

        {txn.failure && (
          <Alert variant="destructive">
            <AlertDescription>
              {txn.failure.what} {txn.failure.nextStep}
            </AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </CardContent>
      <CardFooter
        className={cn(
          "flex gap-2 border-t",
          embedded && `${embeddedCard.padding} border-t-0`,
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            setAgreed(false);
            act.mutate({ action: "cancel" });
          }}
        >
          {t("abdm_cancel")}
        </Button>
        {txn.status === "mobile_verified" && (
          <Button
            type="button"
            size="sm"
            className="ml-auto"
            disabled={
              busy ||
              !username ||
              !email ||
              !password ||
              !confirm ||
              Object.keys(problems).length > 0 ||
              !category ||
              !subCategory ||
              !stateLgd ||
              !districtLgd
            }
            onClick={() =>
              act.mutate({
                action: "finish",
                body: {
                  username,
                  email,
                  password,
                  category_code: category,
                  sub_category_code: subCategory,
                  state_code: stateLgd,
                  district_code: districtLgd,
                  role,
                },
              })
            }
          >
            {busy && <Loader2 className="size-4 animate-spin" />}{" "}
            {t("abdm_hpid_create")}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
