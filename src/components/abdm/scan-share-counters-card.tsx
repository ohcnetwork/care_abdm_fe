import { relayMessage } from "@/components/abdm/abha-wizard";
import {
  CounterGroups,
  CounterQrDialog,
  ResourceIcon,
} from "@/components/abdm/scan-share-qr";
import {
  counterKeys,
  groupCounters,
  resourceTypeLabel,
  useCounters,
} from "@/components/abdm/scan-share-shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/use-translation";
import {
  type CareNamedRow,
  type ScanShareCounter,
  type ScanShareCounterCreate,
  type ScanShareResourceType,
  scanShareRoutes,
} from "@/lib/api/identity";
import { mutate, query } from "@/lib/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, QrCode, Trash2 } from "lucide-react";
import { useState } from "react";

const CODE_RE = /^[A-Za-z0-9]{1,20}$/;
const PICKER_LIMIT = 50;
// CARE's Select cannot hold an empty value, so "no category of its own" has a value of its own.
const DEFAULT_CATEGORY = "default";

/**
 * ABDM settings: the facility's Scan & Share QRs. Each QR is tied to a CARE healthcare service or
 * location; a share at it lands in that resource's primary queue for today with the next CARE
 * token (care_abdm_be services/identity/share/queue.py). An optional token category picks the
 * series; without one the facility's default category for that kind of queue is used.
 */
export default function ScanShareCountersCard({
  facilityId,
  hipId,
}: {
  facilityId: string;
  hipId?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const counters = useCounters(facilityId);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<ScanShareCounter>();
  const [removing, setRemoving] = useState<ScanShareCounter>();

  const remove = useMutation({
    mutationFn: (counterId: string) =>
      mutate(scanShareRoutes.deleteCounter, {
        pathParams: { counterId },
        queryParams: { facility: facilityId },
        silent: true,
      })(undefined),
    onSuccess: () => {
      setRemoving(undefined);
      qc.invalidateQueries({ queryKey: counterKeys(facilityId) });
    },
  });

  const groups = groupCounters(counters.data?.results ?? []);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <QrCode className="text-muted-foreground size-4" />
          {t("abdm_section_scan_share")}
        </CardTitle>
        <CardDescription>{t("abdm_section_scan_share_help")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {!hipId && (
          <Alert variant="warning">
            <AlertDescription>{t("abdm_reg_qr_needs_hip")}</AlertDescription>
          </Alert>
        )}

        {counters.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : counters.isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              {relayMessage(counters.error, t("abdm_error_generic"))}
            </AlertDescription>
          </Alert>
        ) : groups.length === 0 ? (
          !adding && (
            <EmptyState
              icon={<QrCode className="text-primary size-6" />}
              title={t("abdm_qr_none")}
            />
          )
        ) : (
          <CounterGroups
            groups={groups}
            actions={(counter) => (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelected(counter)}
                >
                  <QrCode /> {t("abdm_show_qr")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("abdm_remove_counter")}
                  onClick={() => {
                    remove.reset();
                    setRemoving(counter);
                  }}
                >
                  <Trash2 />
                </Button>
              </>
            )}
          />
        )}

        {adding && (
          <NewCounterForm
            facilityId={facilityId}
            taken={(counters.data?.results ?? []).map((c) =>
              c.code.toLowerCase(),
            )}
            onDone={(created) => {
              setAdding(false);
              if (created) setSelected(created);
            }}
          />
        )}
      </CardContent>
      {!adding && (
        <CardFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hipId}
            onClick={() => setAdding(true)}
          >
            <Plus /> {t("abdm_qr_add")}
          </Button>
        </CardFooter>
      )}

      <CounterQrDialog
        counter={selected}
        facilityId={facilityId}
        onOpenChange={(open) => !open && setSelected(undefined)}
      />

      <AlertDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("abdm_remove_counter")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("abdm_qr_remove_confirm", { code: removing?.code ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {remove.isError && (
            <Alert variant="destructive">
              <AlertDescription>
                {relayMessage(remove.error, t("abdm_error_generic"))}
              </AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("abdm_cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={remove.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (removing) remove.mutate(removing.id);
              }}
            >
              {t("abdm_remove_counter")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function NewCounterForm({
  facilityId,
  taken,
  onDone,
}: {
  facilityId: string;
  taken: string[];
  onDone: (created?: ScanShareCounter) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [type, setType] = useState<ScanShareResourceType>("healthcare_service");
  const [resource, setResource] = useState<CareNamedRow | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(DEFAULT_CATEGORY);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");

  const resources = useQuery({
    queryKey: ["abdm", "care", type, facilityId, search],
    queryFn: query.debounced(
      type === "location"
        ? scanShareRoutes.careLocations
        : scanShareRoutes.careHealthcareServices,
      {
        pathParams: { facilityId },
        queryParams: {
          limit: String(PICKER_LIMIT),
          ...(search ? { name: search } : {}),
        },
        silent: true,
      },
    ),
    retry: false,
  });
  const categories = useQuery({
    queryKey: ["abdm", "care", "token-categories", facilityId, type],
    queryFn: query(scanShareRoutes.careTokenCategories, {
      pathParams: { facilityId },
      queryParams: { resource_type: type, limit: String(PICKER_LIMIT) },
      silent: true,
    }),
    retry: false,
  });

  const create = useMutation<ScanShareCounter, unknown, ScanShareCounterCreate>(
    {
      mutationFn: mutate(scanShareRoutes.createCounter, { silent: true }),
      onSuccess: (created) => {
        qc.invalidateQueries({ queryKey: counterKeys(facilityId) });
        onDone(created);
      },
    },
  );

  const codeTaken = taken.includes(code.toLowerCase());
  const valid = CODE_RE.test(code) && !codeTaken && !!resource;
  const defaultCategory = categories.data?.results.find((c) => c.default);

  const submit = () => {
    if (!valid || !resource) return;
    create.mutate({
      code,
      name: name.trim(),
      resource_type: type,
      resource_id: resource.id,
      category: category === DEFAULT_CATEGORY ? null : category,
    });
  };

  return (
    <form
      className="grid gap-4 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-1.5">
        <Label>{t("abdm_qr_link_to")}</Label>
        <Tabs
          value={type}
          onValueChange={(value) => {
            setType(value as ScanShareResourceType);
            setResource(null);
            setSearch("");
            setCategory(DEFAULT_CATEGORY);
          }}
        >
          <TabsList className="w-full">
            {(["healthcare_service", "location"] as const).map((key) => (
              <TabsTrigger key={key} value={key}>
                <ResourceIcon type={key} /> {resourceTypeLabel(key, t)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="abdm-qr-resource">{resourceTypeLabel(type, t)}</Label>
        <Combobox<CareNamedRow>
          items={resources.data?.results ?? []}
          value={resource}
          itemToStringLabel={(row) => row.name}
          isItemEqualToValue={(option, chosen) => option.id === chosen.id}
          filter={null}
          onInputValueChange={(value, details) => {
            if (
              details.reason === "input-change" ||
              details.reason === "input-clear"
            ) {
              setSearch(value);
              setResource(null);
            }
          }}
          onValueChange={(row) => setResource(row)}
        >
          <ComboboxInput
            id="abdm-qr-resource"
            className="w-full"
            showClear
            placeholder={t("abdm_qr_search")}
          />
          <ComboboxContent>
            <ComboboxEmpty>
              {resources.isFetching
                ? t("abdm_loading")
                : t("abdm_qr_no_matches")}
            </ComboboxEmpty>
            <ComboboxList>
              {(row: CareNamedRow) => (
                <ComboboxItem key={row.id} value={row}>
                  {row.name}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
        {resources.isError && (
          <p className="text-destructive text-xs">
            {relayMessage(resources.error, t("abdm_error_generic"))}
          </p>
        )}
        <p className="text-muted-foreground text-xs">
          {t("abdm_qr_queue_help")}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-qr-code">{t("abdm_counter_code")}</Label>
          <Input
            id="abdm-qr-code"
            value={code}
            maxLength={20}
            placeholder="OPD1"
            aria-invalid={codeTaken || undefined}
            onChange={(e) =>
              setCode(e.target.value.replace(/[^A-Za-z0-9]/g, ""))
            }
          />
          <p
            className={
              codeTaken
                ? "text-destructive text-xs"
                : "text-muted-foreground text-xs"
            }
          >
            {codeTaken ? t("abdm_qr_code_taken") : t("abdm_counter_code_help")}
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-qr-name">{t("abdm_qr_name")}</Label>
          <Input
            id="abdm-qr-name"
            value={name}
            maxLength={100}
            placeholder={t("abdm_qr_name_placeholder")}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="abdm-qr-category">{t("abdm_qr_category")}</Label>
        <Select
          value={category}
          onValueChange={setCategory}
          disabled={categories.isLoading}
        >
          <SelectTrigger id="abdm-qr-category" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT_CATEGORY}>
              {defaultCategory
                ? t("abdm_qr_category_default_named", {
                    name: `${defaultCategory.name} (${defaultCategory.shorthand})`,
                  })
                : t("abdm_qr_category_default_abdm")}
            </SelectItem>
            {(categories.data?.results ?? []).map((row) => (
              <SelectItem key={row.id} value={row.id}>
                {row.name} ({row.shorthand})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {create.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {relayMessage(create.error, t("abdm_error_generic"))}
          </AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onDone()}
        >
          {t("abdm_cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={!valid || create.isPending}>
          <QrCode /> {t("abdm_qr_create")}
        </Button>
      </div>
    </form>
  );
}
