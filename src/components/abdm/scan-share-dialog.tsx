import { relayMessage } from "@/components/abdm/abha-wizard";
import { ScanQrBoard } from "@/components/abdm/scan-share-qr";
import { useCounters } from "@/components/abdm/scan-share-shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/use-translation";
import { scanShareRoutes, tokenLabel } from "@/lib/api/identity";
import { query } from "@/lib/request";
import { useQuery } from "@tanstack/react-query";
import { QrCode, Search, Ticket, UserRound } from "lucide-react";
import { useState } from "react";

// CARE's Select cannot hold an empty value.
const ANY_COUNTER = "any";

/**
 * Scan & Share at the desk (care_abdm_be). A person scans a QR in the PHR app; the backend
 * registers or matches the patient and gives them the next CARE token in the primary queue of
 * the QR's healthcare service or location, whose number the PHR app shows. The desk types that
 * number here to open the patient. Tab two shows the facility's QRs.
 */
export default function ScanShareDialog({
  facilityId,
  open,
  onOpenChange,
  onOpenPatient,
}: {
  facilityId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenPatient: (patientId: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("abdm_scan_share")}</DialogTitle>
          <DialogDescription>{t("abdm_scan_share_help")}</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="token">
          <TabsList className="w-full">
            <TabsTrigger value="token">
              <Ticket /> {t("abdm_scan_share_by_token")}
            </TabsTrigger>
            <TabsTrigger value="qr">
              <QrCode /> {t("abdm_counter_qr")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="token">
            <TokenLookup
              facilityId={facilityId}
              onOpenPatient={onOpenPatient}
            />
          </TabsContent>
          <TabsContent value="qr">
            <ScanQrBoard
              facilityId={facilityId}
              onOpenPatient={onOpenPatient}
            />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function TokenLookup({
  facilityId,
  onOpenPatient,
}: {
  facilityId: string;
  onOpenPatient: (patientId: string) => void;
}) {
  const { t } = useTranslation();
  const counters = useCounters(facilityId);
  const [value, setValue] = useState("");
  const [counter, setCounter] = useState(ANY_COUNTER);
  const [token, setToken] = useState<string>();

  const found = useQuery({
    queryKey: ["abdm", "scan-share", "token", token, counter],
    queryFn: query(scanShareRoutes.scanShareByToken, {
      queryParams: { token, ...(counter !== ANY_COUNTER ? { counter } : {}) },
      silent: true,
    }),
    enabled: !!token,
    retry: false,
  });

  const p = found.data;
  return (
    <div className="grid gap-3">
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (/^\d+$/.test(value)) setToken(value);
        }}
      >
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor="abdm-share-token">{t("abdm_token_number")}</Label>
          <Input
            id="abdm-share-token"
            inputMode="numeric"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
            placeholder="12"
          />
        </div>
        <Button type="submit" disabled={!value || found.isFetching}>
          <Search /> {t("abdm_find")}
        </Button>
      </form>
      {(counters.data?.results.length ?? 0) > 0 && (
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-share-counter">{t("abdm_qr_scanned_at")}</Label>
          <Select value={counter} onValueChange={setCounter}>
            <SelectTrigger id="abdm-share-counter" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY_COUNTER}>{t("abdm_qr_any")}</SelectItem>
              {counters.data?.results.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.resource.name} · {c.name || c.code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {found.isFetching && <Skeleton className="h-16 w-full" />}
      {found.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {relayMessage(found.error, t("abdm_error_generic"))}
          </AlertDescription>
        </Alert>
      )}
      {p && !found.isFetching && (
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div className="min-w-0 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-semibold">{p.name}</span>
              <Badge variant="neutral" size="sm">
                <Ticket />{" "}
                {tokenLabel(
                  p.token as {
                    number: number;
                    category?: { shorthand?: string } | null;
                  },
                )}
              </Badge>
            </div>
            <div className="text-muted-foreground font-mono text-xs">
              {[
                p.phone_number,
                p.date_of_birth ??
                  (p.year_of_birth ? String(p.year_of_birth) : null),
                p.gender,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
          <Button type="button" size="sm" onClick={() => onOpenPatient(p.id)}>
            <UserRound /> {t("abdm_open_patient")}
          </Button>
        </div>
      )}
    </div>
  );
}
