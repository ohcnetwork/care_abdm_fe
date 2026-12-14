import { Button } from "@/components/ui/button";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { useTranslation } from "@/hooks/use-translation";
import { useEffect, useState } from "react";

/**
 * Shared OTP entry for every ABDM flow (ABHA enrol/login, HPR login, HPID
 * creation, HFR facility OTP). All ABDM OTPs are 6 numeric digits, so the
 * slotted Care UI `input-otp` is the single entry widget — do not hand-roll a
 * plain `Input` for an OTP.
 */
export function OtpField({
  value,
  onChange,
  onEnter,
  autoFocus,
  disabled,
  length = 6,
  className,
  containerClassName = "justify-center",
}: {
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  autoFocus?: boolean;
  disabled?: boolean;
  length?: number;
  className?: string;
  containerClassName?: string;
}) {
  return (
    <InputOTP
      maxLength={length}
      value={value}
      onChange={(v) => onChange(v.replace(/\D/g, ""))}
      autoFocus={autoFocus}
      disabled={disabled}
      onKeyDown={(e) => {
        if (e.key === "Enter" && value.length === length) onEnter?.();
      }}
      containerClassName={containerClassName}
      className={className}
    >
      <InputOTPGroup>
        {Array.from({ length }, (_, i) => (
          <InputOTPSlot key={i} index={i} className="size-11 text-lg" />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}

/** NHA's text for a third resend (CRT_ABHA_106, VRFY_ABHA_304, VRFY_ABHA_405), shown as written. */
export const RESEND_LIMIT_MESSAGE =
  "Maximum OTP resend attempts reached. Please try again after 30 mins";

/**
 * Resend for an OTP. With `limit` (every ABHA OTP: NHA allows 2 resends, 60 s apart) it shows
 * the counter, and a press past the limit shows NHA's message without calling `onResend`;
 * `used` and `availableAt` come from the server's session, which enforces the same rule.
 * Without `limit` it is the plain 60-second timer the other ABDM flows use.
 */
export function ResendTimer({
  seconds = 60,
  onResend,
  disabled,
  resetKey,
  limit,
  used = 0,
  availableAt,
}: {
  seconds?: number;
  onResend: () => void;
  disabled?: boolean;
  resetKey: string;
  limit?: number;
  used?: number;
  /** ISO time the next resend is allowed (from the session); overrides `seconds`. */
  availableAt?: string | null;
}) {
  const { t } = useTranslation();
  const startLeft = () => {
    if (!availableAt) return seconds;
    const ms = new Date(availableAt).getTime() - Date.now();
    return Number.isFinite(ms) ? Math.max(Math.ceil(ms / 1000), 0) : seconds;
  };
  const [left, setLeft] = useState(startLeft);
  const [limitHit, setLimitHit] = useState(false);
  useEffect(() => {
    setLeft(startLeft());
    setLimitHit(false);
    const id = setInterval(() => setLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, resetKey, availableAt, used]);
  const exhausted = limit !== undefined && used >= limit;
  return (
    <div className="flex flex-col items-center gap-1">
      <Button
        type="button"
        variant="link"
        size="xs"
        disabled={disabled || left > 0}
        onClick={() => (exhausted ? setLimitHit(true) : onResend())}
        className="text-muted-foreground"
      >
        {left > 0
          ? t("abdm_resend_in", { seconds: left })
          : t("abdm_resend_otp")}
      </Button>
      {limit !== undefined && (
        <span className="text-muted-foreground text-xs" aria-live="polite">
          {t("abdm_resend_counter", { used, limit })}
        </span>
      )}
      {limitHit && (
        <span className="text-destructive text-center text-xs" role="alert">
          {RESEND_LIMIT_MESSAGE}
        </span>
      )}
    </div>
  );
}
