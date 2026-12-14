import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

/**
 * The Aadhaar number field every M1 route shares (CRT_ABHA_104, CRT_ABHA_304, VRFY_ABHA_401).
 *
 * It takes 12 digits and nothing else: fewer or more digits, a letter or a special character
 * shows "Aadhaar Number is not valid" (NHA's own text) and the caller sends nothing. Once
 * entered, the number is shown masked as `XXXX XXXX 1234`, with an eye toggle to read it back
 * (S5). The value handed to `onChange` is what the desk typed; `aadhaarDigits` /
 * `aadhaarValid` turn it into the number to send.
 */

// Verhoeff, as UIDAI checks the last digit (care_abdm_be checks it again).
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

function verhoeff(digits: string) {
  let c = 0;
  digits
    .split("")
    .reverse()
    .forEach((ch, i) => {
      c = D[c][P[i % 8][Number(ch)]];
    });
  return c === 0;
}

/** The digits of what was typed, spaces removed. */
export const aadhaarDigits = (raw: string) => raw.replace(/\s/g, "");

/** 12 digits, not starting with 0 or 1, with a valid check digit. */
export const aadhaarValid = (raw: string) => {
  const d = aadhaarDigits(raw);
  return /^[2-9]\d{11}$/.test(d) && verhoeff(d);
};

export const maskAadhaar = (raw: string) => {
  const d = aadhaarDigits(raw);
  return d.length >= 4 ? `XXXX XXXX ${d.slice(-4)}` : d;
};

export default function AadhaarField({
  id = "abdm-aadhaar",
  value,
  onChange,
  label,
  autoFocus,
  disabled,
  onEnter,
}: {
  id?: string;
  value: string;
  onChange: (raw: string) => void;
  label?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  onEnter?: () => void;
}) {
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const [touched, setTouched] = useState(false);
  const digits = aadhaarDigits(value);
  const invalid = touched && digits.length > 0 && !aadhaarValid(value);
  // Anything but digits (and the spaces we add) is refused at once; a short number once the desk leaves the field.
  const badChars = /[^\d\s]/.test(value) || digits.length > 12;
  const showError = badChars || invalid;
  const masked = !focused && !shown && digits.length === 12 && !badChars;
  const display = masked
    ? maskAadhaar(value)
    : /^\d+$/.test(digits)
      ? digits.replace(/(\d{4})(?=\d)/g, "$1 ")
      : value;

  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label ?? t("abdm_aadhaar_number")}</Label>
      <div className="flex items-center gap-1">
        <Input
          id={id}
          inputMode="numeric"
          maxLength={16}
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={disabled}
          placeholder="0000 0000 0000"
          aria-invalid={showError || undefined}
          aria-describedby={showError ? `${id}-error` : undefined}
          className="font-mono text-lg tracking-[0.2em]"
          value={display}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setTouched(true);
          }}
          onChange={(e) => onChange(e.target.value.replace(/^\s+/, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              setTouched(true);
              if (aadhaarValid(value)) onEnter?.();
            }
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={!digits}
          aria-label={shown ? t("abdm_hide_aadhaar") : t("abdm_show_aadhaar")}
          aria-pressed={shown}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? <EyeOff /> : <Eye />}
        </Button>
      </div>
      {showError && (
        <p id={`${id}-error`} className="text-destructive text-xs" role="alert">
          {t("abdm_aadhaar_not_valid")}
        </p>
      )}
    </div>
  );
}
