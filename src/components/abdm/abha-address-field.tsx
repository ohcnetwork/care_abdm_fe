import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { CheckCircle2, XCircle } from "lucide-react";

/**
 * The ABHA address of the person's own choosing (CRT_ABHA_112), with NHA's rules printed
 * beside it, each green when met and red when not:
 *   8 to 18 characters including the suffix (@sbx or @abdm), letters and digits, at most one
 *   dot and one underscore, neither first nor last.
 * The suffix comes from care_abdm_be (ABDM_ABHA_ADDRESS_SUFFIX / ABDM_CM_ID), never a constant.
 */

const MIN = 8;
const MAX = 18;

export type AddressRule = { key: string; ok: boolean };

export function addressRules(local: string, suffix: string): AddressRule[] {
  const total = local.length + suffix.length;
  return [
    { key: "length", ok: total >= MIN && total <= MAX },
    { key: "chars", ok: local.length > 0 && /^[A-Za-z0-9._]+$/.test(local) },
    {
      key: "special_count",
      ok:
        (local.match(/\./g) ?? []).length <= 1 &&
        (local.match(/_/g) ?? []).length <= 1,
    },
    {
      key: "special_edges",
      ok: local.length > 0 && !/^[._]|[._]$/.test(local),
    },
  ];
}

export const addressValid = (local: string, suffix: string) =>
  addressRules(local, suffix).every((r) => r.ok);

export default function AbhaAddressField({
  value,
  onChange,
  suffix,
  autoFocus,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  suffix: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const rules = addressRules(value, suffix);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="abdm-address">{t("abdm_abha_address")}</Label>
      <div className="flex items-center gap-1">
        <Input
          id="abdm-address"
          autoFocus={autoFocus}
          disabled={disabled}
          autoComplete="off"
          className="font-mono"
          value={value}
          // Keep what was typed (a refused character shows its rule in red) but never the suffix.
          onChange={(e) => onChange(e.target.value.replace(/@.*$/, "").trim())}
        />
        <span className="text-muted-foreground font-mono text-sm">
          {suffix}
        </span>
      </div>
      <ul className="grid gap-0.5" aria-label={t("abdm_address_rules")}>
        {rules.map((r) => (
          <li
            key={r.key}
            className={cn(
              "flex items-center gap-1.5 text-xs",
              r.ok ? "text-emerald-600" : "text-destructive",
            )}
          >
            {r.ok ? (
              <CheckCircle2 className="size-3.5" aria-hidden />
            ) : (
              <XCircle className="size-3.5" aria-hidden />
            )}
            <span>
              {t(`abdm_address_rule_${r.key}`, { min: MIN, max: MAX, suffix })}
            </span>
            <span className="sr-only">
              {r.ok ? t("abdm_rule_met") : t("abdm_rule_not_met")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
