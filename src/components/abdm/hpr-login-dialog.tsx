import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import NhprField from "@/components/abdm/nhpr-field";
import { OtpField } from "@/components/abdm/otp-field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  errorMessage,
  hprQueryKey,
  selectClass,
} from "@/components/abdm/nhpr-shared";
import { useTranslation } from "@/hooks/use-translation";
import careApi, {
  type AbdmHprPublicRecord,
} from "@/lib/careApi";
import {
  type BeRegistrySession,
  type HprState,
  forgetPendingLogin,
} from "@/lib/api/registry";
import { HttpError, mutate, query } from "@/lib/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, KeyRound, Loader2, Search, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * HPR login (ADR-015). The person types their HPR ID; the plug shows the public record behind it
 * (`searchByHprId`) so a typo is caught before the password goes out. Methods: password, Aadhaar
 * OTP, and (when HPR names it for the ID) mobile OTP: care_abdm_be verifies all three
 * (`hpr/auth/`). The token stays on the server; the dialog only learns that the session is active.
 *
 * care_abdm_be adds 2 ways back in, as views of this dialog: "Forgot password" (`hpr/profile/
 * recover_password/` -> `reset_password/`) and "Forgot HPR ID" (`hpr/recover/`).
 */

type Method = "password" | "aadhaar_otp" | "mobile_otp";
type View = "login" | "forgot" | "recover";

export default function HprLoginDialog({
  open,
  onOpenChange,
  pendingLogin,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pendingLogin: HprState["pendingLogin"];
  onDone?: (state: HprState) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [hprId, setHprId] = useState("");
  const [method, setMethod] = useState<Method>("password");
  const [view, setView] = useState<View>("login");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setPassword("");
    setOtp("");
    setError(undefined);
    setView("login");
  }, [open]);

  const trimmed = hprId.trim();
  // 1 registry call per complete id (registries/nhpr/hpr: the 14-digit number or `name@hpr.abdm`),
  // not 1 per keystroke: the sandbox answers HTTP 422 "Invalid HPID" to every partial value.
  const complete =
    /^\d{2}-?\d{4}-?\d{4}-?\d{4}$/.test(trimmed) ||
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,}@hpr\.abdm$/i.test(trimmed);
  const record = useQuery<AbdmHprPublicRecord>({
    queryKey: ["abdm", "hpr", "verify-id", trimmed],
    queryFn: query.debounced(careApi.hprVerifyId, {
      queryParams: { hpr_id: trimmed },
      silent: true,
    }),
    enabled: open && complete && !pendingLogin,
    retry: false,
  });
  // care_abdm_be answers an unknown ID with HPR's own refusal (400), not 404.
  const recordUnknown =
    record.isError && [400, 404].includes((record.error as HttpError).status);
  /** True when the registry names a mobile method for this HPR ID (findings N5). */
  const mobileOffered = Boolean(
    record.data?.auth_methods.some((m) => m.toLowerCase().includes("mobile")),
  );

  const apply = async (state: HprState) => {
    // A refetch already under way (the window regained focus after the OTP was read on a phone)
    // would put the "not logged in" answer back over this one.
    await qc.cancelQueries({ queryKey: hprQueryKey });
    qc.setQueryData(hprQueryKey, state);
    onDone?.(state);
  };
  const login = useMutation<HprState, unknown, void>({
    mutationFn: () =>
      mutate(careApi.hprLogin, { silent: true })({
        method,
        hpr_id: trimmed,
        password: method === "password" ? password : undefined,
        mobile: method === "mobile_otp" ? mobile : undefined,
      }),
    onMutate: () => setError(undefined),
    onSuccess: async (state) => {
      await apply(state);
      if (state.session.active) onOpenChange(false);
    },
    onError: (e) => setError(errorMessage(e, t("abdm_hpr_login_failed"))),
  });
  const verify = useMutation<HprState, unknown, string>({
    mutationFn: (code) =>
      mutate(careApi.hprLoginVerify, { silent: true })({
        login_id: pendingLogin?.id ?? "",
        otp: code,
      }),
    onMutate: () => setError(undefined),
    onSuccess: async (state) => {
      await apply(state);
      if (state.session.active) onOpenChange(false);
    },
    onError: (e) => setError(errorMessage(e, t("abdm_hpr_login_failed"))),
  });
  const busy = login.isPending || verify.isPending;
  const methods: Method[] = mobileOffered
    ? ["password", "aadhaar_otp", "mobile_otp"]
    : ["password", "aadhaar_otp"];
  const restart = () => {
    forgetPendingLogin();
    setOtp("");
    qc.invalidateQueries({ queryKey: hprQueryKey });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="text-muted-foreground size-4" />
            {t("abdm_hpr_login_title")}
          </DialogTitle>
          <DialogDescription>{t("abdm_hpr_login_intro")}</DialogDescription>
        </DialogHeader>

        {view === "forgot" ? (
          <ForgotPassword
            initialId={trimmed}
            onBack={() => setView("login")}
          />
        ) : view === "recover" ? (
          <RecoverId
            onBack={() => setView("login")}
            onFound={(id) => {
              setHprId(id);
              setView("login");
            }}
          />
        ) : pendingLogin ? (
          <div className="grid gap-3 text-sm">
            <p>
              {t("abdm_hpr_otp_sent", {
                id: pendingLogin.hprId,
                mobile: pendingLogin.mobileMasked || "******",
              })}
            </p>
            <NhprField labelKey="abdm_otp" htmlFor="abdm-hpr-otp">
              <OtpField
                value={otp}
                onChange={(next) => {
                  setOtp(next);
                  if (next.length === 6 && next !== otp && !busy)
                    verify.mutate(next);
                }}
                autoFocus
                disabled={verify.isPending}
                containerClassName="justify-start"
              />
            </NhprField>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="justify-self-start px-0"
              disabled={busy}
              onClick={restart}
            >
              {t("abdm_reg_login_start_over")}
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 text-sm">
            <NhprField labelKey="abdm_hpr_id" htmlFor="abdm-hpr-id">
              <Input
                id="abdm-hpr-id"
                placeholder="name@hpr.abdm"
                value={hprId}
                onChange={(e) => setHprId(e.target.value)}
                autoComplete="username"
              />
              <span className="text-muted-foreground min-h-4 text-xs">
                {record.isFetching && t("abdm_hpr_checking")}
                {record.data &&
                  `${record.data.name} · ${record.data.hpr_id_number} · ${record.data.auth_methods.join(", ")}`}
                {recordUnknown && t("abdm_hpr_id_unknown")}
                {record.isError &&
                  !recordUnknown &&
                  errorMessage(record.error, t("abdm_hpr_id_check_failed"))}
              </span>
            </NhprField>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">
                {t("abdm_hpr_login_method")}
              </span>
              <RadioGroup
                value={method}
                onValueChange={(next) => setMethod(next as Method)}
                className={
                  methods.length === 3
                    ? "grid-cols-1 gap-2 sm:grid-cols-3"
                    : "grid-cols-2 gap-2"
                }
              >
                {methods.map((m) => (
                  <label
                    key={m}
                    className="border-input has-[[data-checked]]:border-primary has-[[data-checked]]:bg-primary/5 flex cursor-pointer items-center gap-2.5 rounded-lg border p-3"
                  >
                    <RadioGroupItem value={m} />
                    {t(`abdm_hpr_method_${m}`)}
                  </label>
                ))}
              </RadioGroup>
            </div>
            {method === "password" && (
              <NhprField
                labelKey="abdm_hpr_password"
                htmlFor="abdm-hpr-password"
              >
                <Input
                  id="abdm-hpr-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </NhprField>
            )}
            {method === "mobile_otp" && (
              <NhprField
                label={t("abdm_reg_mobile")}
                htmlFor="abdm-hpr-mobile"
                hint={t("abdm_reg_login_mobile_hint")}
              >
                <Input
                  id="abdm-hpr-mobile"
                  inputMode="numeric"
                  maxLength={10}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
                />
              </NhprField>
            )}
            <div className="flex flex-wrap gap-x-4">
              <Button
                type="button"
                variant="link"
                size="sm"
                className="px-0"
                onClick={() => setView("forgot")}
              >
                <KeyRound className="size-3.5" />
                {t("abdm_reg_forgot_password")}
              </Button>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="px-0"
                onClick={() => setView("recover")}
              >
                <Search className="size-3.5" />
                {t("abdm_reg_forgot_id")}
              </Button>
            </div>
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t("abdm_cancel")}
          </Button>
          {view !== "login" ? null : pendingLogin ? (
            <Button
              type="button"
              disabled={busy || otp.length < 4}
              onClick={() => verify.mutate(otp)}
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t("abdm_verify")}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={
                busy ||
                trimmed.length < 3 ||
                (method === "password" && !password) ||
                (method === "mobile_otp" && mobile.length !== 10)
              }
              onClick={() => login.mutate()}
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              {method === "password" ? t("abdm_hpr_login") : t("abdm_send_otp")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Forgot password: an OTP to the Aadhaar-linked mobile or the HPR account's mobile, then the OTP
 * and a new password (care_abdm_be `hpr/profile/recover_password/`, `reset_password/`).
 */
function ForgotPassword({
  initialId,
  onBack,
}: {
  initialId: string;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [hprId, setHprId] = useState(initialId);
  const [via, setVia] = useState<"aadhaar" | "mobile">("mobile");
  const [session, setSession] = useState<BeRegistrySession | null>(null);
  const [otp, setOtp] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();
  const send = useMutation({
    mutationFn: () =>
      mutate(careApi.hprRecoverPassword, { silent: true })({
        hpr_id: hprId.trim(),
        method: via,
      }),
    onMutate: () => setError(undefined),
    onSuccess: setSession,
    onError: (e) => setError(errorMessage(e, t("abdm_reg_forgot_failed"))),
  });
  const reset = useMutation({
    mutationFn: () =>
      mutate(careApi.hprResetPassword, { silent: true })({
        session: session?.id ?? "",
        otp,
        new_password: next,
      }),
    onMutate: () => setError(undefined),
    onSuccess: () => setDone(true),
    onError: (e) => setError(errorMessage(e, t("abdm_reg_forgot_failed"))),
  });
  const busy = send.isPending || reset.isPending;
  return (
    <div className="grid gap-3 text-sm">
      <span className="flex items-center gap-2 font-medium">
        <KeyRound className="text-muted-foreground size-4" />
        {t("abdm_reg_forgot_password")}
      </span>
      {done ? (
        <Alert variant="success">
          <AlertDescription>{t("abdm_reg_password_reset_done")}</AlertDescription>
        </Alert>
      ) : !session ? (
        <>
          <NhprField labelKey="abdm_hpr_id" htmlFor="abdm-forgot-id">
            <Input
              id="abdm-forgot-id"
              placeholder="name@hpr.abdm"
              value={hprId}
              onChange={(e) => setHprId(e.target.value)}
            />
          </NhprField>
          <RadioGroup
            value={via}
            onValueChange={(v) => setVia(v as "aadhaar" | "mobile")}
            className="grid-cols-2 gap-2"
          >
            {(["mobile", "aadhaar"] as const).map((m) => (
              <label
                key={m}
                className="border-input has-[[data-checked]]:border-primary has-[[data-checked]]:bg-primary/5 flex cursor-pointer items-center gap-2.5 rounded-lg border p-3"
              >
                <RadioGroupItem value={m} />
                {t(`abdm_reg_otp_via_${m}`)}
              </label>
            ))}
          </RadioGroup>
        </>
      ) : (
        <>
          <p>
            {session.message ||
              t("abdm_reg_otp_sent_to", {
                mobile: session.mobile_masked || "******",
              })}
          </p>
          <NhprField labelKey="abdm_otp" htmlFor="abdm-forgot-otp">
            <OtpField
              value={otp}
              onChange={setOtp}
              autoFocus
              containerClassName="justify-start"
            />
          </NhprField>
          <NhprField
            label={t("abdm_reg_new_password")}
            htmlFor="abdm-forgot-new"
            hint={t("abdm_reg_password_rule")}
          >
            <Input
              id="abdm-forgot-new"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </NhprField>
        </>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="size-4" /> {t("abdm_back")}
        </Button>
        {!done && (
          <Button
            type="button"
            size="sm"
            className="ml-auto"
            disabled={
              busy ||
              (session
                ? otp.length < 4 || next.length < 8
                : hprId.trim().length < 3)
            }
            onClick={() => (session ? reset.mutate() : send.mutate())}
          >
            {busy && <Loader2 className="size-4 animate-spin" />}
            {session ? t("abdm_reg_reset_password") : t("abdm_send_otp")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Every HPR ID in a recover answer, whatever its nesting (HPR does not document it). */
function recoveredIds(answer: unknown): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === "object") {
      const o = node as Record<string, unknown>;
      const id = o.hprId ?? o.hprIdNumber ?? o.hpr_id;
      if (typeof id === "string" && id)
        out.push({ id, name: String(o.name ?? o.fullName ?? "") });
      else Object.values(o).forEach(walk);
    }
  };
  walk(answer);
  return out;
}

/**
 * Forgot HPR ID: an OTP to a mobile (then the person's name, gender and birth date, which HPR
 * matches) or to the Aadhaar-linked mobile (care_abdm_be `hpr/recover/`).
 */
function RecoverId({
  onBack,
  onFound,
}: {
  onBack: () => void;
  onFound: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [via, setVia] = useState<"mobile" | "aadhaar">("mobile");
  const [value, setValue] = useState("");
  const [session, setSession] = useState<BeRegistrySession | null>(null);
  const [otp, setOtp] = useState("");
  const [name, setName] = useState("");
  const [gender, setGender] = useState("");
  const [dob, setDob] = useState("");
  const [found, setFound] = useState<{ id: string; name: string }[] | null>(
    null,
  );
  const [error, setError] = useState<string>();
  const send = useMutation({
    mutationFn: () =>
      mutate(careApi.hprRecoverIdRequest, { silent: true })(
        via === "mobile"
          ? { method: "mobile", mobile: value }
          : { method: "aadhaar", aadhaar: value },
      ),
    onMutate: () => setError(undefined),
    onSuccess: setSession,
    onError: (e) => setError(errorMessage(e, t("abdm_reg_recover_failed"))),
  });
  const verify = useMutation({
    mutationFn: () => {
      const [y, m, d] = dob.split("-");
      return mutate(careApi.hprRecoverIdVerify, { silent: true })({
        session: session?.id ?? "",
        otp,
        ...(via === "mobile"
          ? {
              name,
              gender,
              year_of_birth: y,
              month_of_birth: m,
              day_of_birth: d,
            }
          : {}),
      });
    },
    onMutate: () => setError(undefined),
    onSuccess: (answer) => setFound(recoveredIds(answer)),
    onError: (e) => setError(errorMessage(e, t("abdm_reg_recover_failed"))),
  });
  const busy = send.isPending || verify.isPending;
  const valueOk = via === "mobile" ? /^\d{10}$/.test(value) : /^\d{12}$/.test(value);
  const detailsOk = via === "aadhaar" || (name.trim() && gender && dob);
  return (
    <div className="grid gap-3 text-sm">
      <span className="flex items-center gap-2 font-medium">
        <Search className="text-muted-foreground size-4" />
        {t("abdm_reg_forgot_id")}
      </span>
      {found ? (
        found.length ? (
          <ul className="grid gap-2">
            {found.map((r) => (
              <li
                key={r.id}
                className="flex items-center gap-2 rounded-md border p-2"
              >
                <span className="grid">
                  <span className="font-mono text-xs">{r.id}</span>
                  {r.name && (
                    <span className="text-muted-foreground text-xs">
                      {r.name}
                    </span>
                  )}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-auto"
                  onClick={() => onFound(r.id)}
                >
                  {t("abdm_reg_use_this_id")}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("abdm_reg_recover_none")}</p>
        )
      ) : !session ? (
        <>
          <RadioGroup
            value={via}
            onValueChange={(v) => {
              setVia(v as "mobile" | "aadhaar");
              setValue("");
            }}
            className="grid-cols-2 gap-2"
          >
            {(["mobile", "aadhaar"] as const).map((m) => (
              <label
                key={m}
                className="border-input has-[[data-checked]]:border-primary has-[[data-checked]]:bg-primary/5 flex cursor-pointer items-center gap-2.5 rounded-lg border p-3"
              >
                <RadioGroupItem value={m} />
                {t(`abdm_reg_otp_via_${m}`)}
              </label>
            ))}
          </RadioGroup>
          <NhprField
            label={t(via === "mobile" ? "abdm_reg_mobile" : "abdm_reg_aadhaar")}
            htmlFor="abdm-recover-value"
          >
            <Input
              id="abdm-recover-value"
              inputMode="numeric"
              maxLength={via === "mobile" ? 10 : 12}
              autoComplete="off"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
            />
          </NhprField>
        </>
      ) : (
        <>
          <p>
            {t("abdm_reg_otp_sent_to", {
              mobile: session.mobile_masked || "******",
            })}
          </p>
          <NhprField labelKey="abdm_otp" htmlFor="abdm-recover-otp">
            <OtpField
              value={otp}
              onChange={setOtp}
              autoFocus
              containerClassName="justify-start"
            />
          </NhprField>
          {via === "mobile" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <NhprField
                label={t("abdm_reg_full_name")}
                htmlFor="abdm-recover-name"
                className="grid gap-1.5 sm:col-span-3"
              >
                <Input
                  id="abdm-recover-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </NhprField>
              <NhprField label={t("abdm_reg_gender")} htmlFor="abdm-recover-g">
                <select
                  id="abdm-recover-g"
                  className={selectClass}
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                >
                  <option value="" />
                  <option value="M">{t("abdm_reg_gender_m")}</option>
                  <option value="F">{t("abdm_reg_gender_f")}</option>
                  <option value="O">{t("abdm_reg_gender_o")}</option>
                </select>
              </NhprField>
              <NhprField
                label={t("abdm_reg_dob")}
                htmlFor="abdm-recover-dob"
                className="grid gap-1.5 sm:col-span-2"
              >
                <Input
                  id="abdm-recover-dob"
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </NhprField>
            </div>
          )}
        </>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="size-4" /> {t("abdm_back")}
        </Button>
        {!found && (
          <Button
            type="button"
            size="sm"
            className="ml-auto"
            disabled={
              busy || (session ? otp.length < 4 || !detailsOk : !valueOk)
            }
            onClick={() => (session ? verify.mutate() : send.mutate())}
          >
            {busy && <Loader2 className="size-4 animate-spin" />}
            {session ? t("abdm_verify") : t("abdm_send_otp")}
          </Button>
        )}
      </div>
    </div>
  );
}
