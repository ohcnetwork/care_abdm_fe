import { relayMessage } from "@/components/abdm/abha-wizard";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";
import { scanShareRoutes } from "@/lib/api/identity";
import { query } from "@/lib/request";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Printer, QrCode, Search, Ticket, UserRound } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";

/**
 * Scan & Share at the desk (care_abdm_be). A person scans the counter QR in the PHR app; the
 * backend registers or matches the patient and puts them in today's "ABDM Scan and Share
 * Queue" with a CARE token, whose number the PHR app shows. The desk types that number here
 * to open the patient. Tab two prints the QR for a counter.
 */
export default function ScanShareDialog({
  open,
  onOpenChange,
  onOpenPatient,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenPatient: (patientId: string) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"token" | "qr">("token");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("abdm_scan_share")}</DialogTitle>
          <DialogDescription>{t("abdm_scan_share_help")}</DialogDescription>
        </DialogHeader>
        <div className="bg-muted grid grid-cols-2 gap-1 rounded-lg p-1">
          {(
            [
              ["token", Ticket, t("abdm_scan_share_by_token")],
              ["qr", QrCode, t("abdm_counter_qr")],
            ] as const
          ).map(([key, Icon, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition",
                tab === key
                  ? "bg-background shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        {tab === "token" ? (
          <TokenLookup onOpenPatient={onOpenPatient} />
        ) : (
          <CounterQrPanel />
        )}
      </DialogContent>
    </Dialog>
  );
}

function TokenLookup({
  onOpenPatient,
}: {
  onOpenPatient: (patientId: string) => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const [token, setToken] = useState<string>();

  const found = useQuery({
    queryKey: ["abdm", "scan-share", "token", token],
    queryFn: query(scanShareRoutes.scanShareByToken, {
      queryParams: { token },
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
                <Ticket /> {p.token.number}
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

function CounterQrPanel() {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const [counter, setCounter] = useState<string>();

  const qr = useQuery({
    queryKey: ["abdm", "scan-share", "counter", counter],
    queryFn: query(scanShareRoutes.counterQr, {
      queryParams: { counter },
      silent: true,
    }),
    enabled: !!counter,
    retry: false,
  });

  const print = () => {
    const svg = document.getElementById("abdm-counter-qr")?.outerHTML;
    if (!svg || !qr.data) return;
    const w = window.open("", "_blank", "width=480,height=640");
    if (!w) return;
    w.document.write(
      `<html><head><title>${qr.data.counter}</title></head><body style="font-family:sans-serif;text-align:center;padding:32px">` +
        `<h2>${t("abdm_counter_qr_print_title")}</h2>${svg}` +
        `<p style="font-size:20px">${t("abdm_counter")}: <b>${qr.data.counter}</b></p>` +
        `<p style="color:#666">${qr.data.hip_id}</p></body></html>`,
    );
    w.document.close();
    w.focus();
    w.print();
  };

  return (
    <div className="grid gap-3">
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) setCounter(value.trim());
        }}
      >
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor="abdm-counter">{t("abdm_counter")}</Label>
          <Input
            id="abdm-counter"
            value={value}
            maxLength={20}
            onChange={(e) =>
              setValue(e.target.value.replace(/[^A-Za-z0-9]/g, ""))
            }
            placeholder="OPD1"
          />
        </div>
        <Button type="submit" disabled={!value || qr.isFetching}>
          <QrCode /> {t("abdm_show_qr")}
        </Button>
      </form>
      {qr.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {relayMessage(qr.error, t("abdm_error_generic"))}
          </AlertDescription>
        </Alert>
      )}
      {qr.data && (
        <div className="flex flex-col items-center gap-3 rounded-lg border p-4">
          <QRCodeSVG id="abdm-counter-qr" value={qr.data.url} size={220} />
          <div className="text-muted-foreground text-center font-mono text-xs break-all">
            {qr.data.hip_id} · {qr.data.counter}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={print}>
            <Printer /> {t("abdm_print")}
          </Button>
        </div>
      )}
    </div>
  );
}
