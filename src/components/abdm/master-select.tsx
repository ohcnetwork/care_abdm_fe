import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox";
import { useMaster } from "@/components/abdm/nhpr-shared";
import { useTranslation } from "@/hooks/use-translation";
import type { AbdmMasterRow } from "@/lib/careApi";
import { cn } from "@/lib/utils";

/**
 * A searchable list, single or multiple, fed by 1 NHPR code list (`GET nhpr/masters/<kind>`). The registry accepts
 * codes, never display values (registries/nhpr/hfr §Codes, not names), so every coded field of the
 * M4 forms goes through this control. Options load once per kind and parameters (backend cache 24 h).
 */

export default function MasterSelect({
  id,
  kind,
  params = {},
  value,
  onChange,
  disabled,
  placeholder,
  className,
  multiple,
  enabled = true,
}: {
  id?: string;
  kind: string;
  params?: Record<string, string>;
  value: string | string[];
  onChange: (value: string, row?: AbdmMasterRow) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  multiple?: boolean;
  enabled?: boolean;
}) {
  const { t } = useTranslation();
  const anchor = useComboboxAnchor();
  const rows = useMaster(kind, params, enabled);
  const options = rows.data?.results ?? [];
  const locked = disabled || rows.isLoading || !enabled;
  return (
    <div className="grid gap-1">
      {multiple ? (
        <Combobox<AbdmMasterRow, true>
          multiple
          items={options}
          value={options.filter((o) => value.includes(o.code))}
          itemToStringLabel={(row) => row.name}
          isItemEqualToValue={(a, b) => a.code === b.code}
          disabled={locked}
          onValueChange={(picked) =>
            onChange(picked.map((row) => row.code).join(","))
          }
        >
          <ComboboxChips ref={anchor} className={cn("w-full", className)}>
            <ComboboxValue>
              {(picked: AbdmMasterRow[]) => (
                <>
                  {picked.map((row) => (
                    <ComboboxChip key={row.code}>{row.name}</ComboboxChip>
                  ))}
                  <ComboboxChipsInput
                    id={id}
                    disabled={locked}
                    placeholder={
                      rows.isLoading
                        ? t("abdm_master_loading")
                        : picked.length
                          ? ""
                          : (placeholder ?? t("abdm_master_pick"))
                    }
                  />
                </>
              )}
            </ComboboxValue>
          </ComboboxChips>
          <ComboboxContent anchor={anchor}>
            <ComboboxEmpty>{t("abdm_qr_no_matches")}</ComboboxEmpty>
            <ComboboxList>
              {(row: AbdmMasterRow) => (
                <ComboboxItem key={row.code} value={row}>
                  {row.name}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      ) : (
        <Combobox<AbdmMasterRow>
          items={options}
          value={options.find((o) => o.code === value) ?? null}
          itemToStringLabel={(row) => row.name}
          isItemEqualToValue={(a, b) => a.code === b.code}
          disabled={locked}
          onValueChange={(row) => onChange(row?.code ?? "", row ?? undefined)}
        >
          <ComboboxInput
            id={id}
            className={cn("w-full", className)}
            disabled={locked}
            placeholder={
              rows.isLoading
                ? t("abdm_master_loading")
                : (placeholder ?? t("abdm_master_pick"))
            }
          />
          <ComboboxContent>
            <ComboboxEmpty>{t("abdm_qr_no_matches")}</ComboboxEmpty>
            <ComboboxList>
              {(row: AbdmMasterRow) => (
                <ComboboxItem key={row.code} value={row}>
                  {row.name}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      )}
      {rows.isError && (
        <span className="text-destructive text-xs">
          {t("abdm_master_failed")}
        </span>
      )}
    </div>
  );
}
