import { ScanQrBoard } from "@/components/abdm/scan-share-qr";
import PluginComponent from "@/components/common/plugin-component";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { ScanQrCode, Settings } from "lucide-react";
import { navigate, usePath } from "raviger";
import { useState } from "react";
import { createPortal } from "react-dom";

/**
 * Facility sidebar item (manifest `navItems`, rendered through the host's `element` hook in
 * care_fe nav-main.tsx). "ABDM Scan" opens the facility's Scan & Share QRs as cards under their
 * healthcare service or location; a card opens its QR for the patient to scan, and lists the
 * tokens issued at it today.
 *
 * The item copies the host's sidebar markup and classes, like settings-nav-override.tsx. The
 * dialog is portalled to `document.body` inside a PluginComponent of its own: inside the sidebar
 * it would sit in the sidebar's stacking context, and on mobile the sidebar is a sheet that
 * unmounts when it closes.
 */
export default function AbdmScanNavItem() {
  const { t } = useTranslation();
  const path = usePath() ?? "";
  const facilityId = path.match(/^\/facility\/([^/]+)/)?.[1];
  const [open, setOpen] = useState(false);
  if (!facilityId) return null;

  const openPatient = (patientId: string) => {
    setOpen(false);
    navigate(`/facility/${facilityId}/patient/${patientId}`);
  };

  return (
    <li data-sidebar="menu-item" className="group/menu-item relative">
      <button
        type="button"
        data-sidebar="menu-button"
        title={t("abdm_scan_nav")}
        onClick={() => setOpen(true)}
        className={cn(
          "peer/menu-button group/menu-button relative flex min-h-11 w-full cursor-pointer items-center gap-2 overflow-hidden rounded-md px-2.5 py-2 text-left text-base outline-hidden md:min-h-10 md:text-sm",
          "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2",
          "group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2!",
          "[&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate",
          open && "bg-sidebar-accent text-sidebar-accent-foreground",
        )}
      >
        <ScanQrCode />
        <span>{t("abdm_scan_nav")}</span>
      </button>
      {createPortal(
        <PluginComponent>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <ScanQrCode className="size-5" /> {t("abdm_scan_nav_title")}
                </DialogTitle>
                <DialogDescription>{t("abdm_scan_nav_help")}</DialogDescription>
              </DialogHeader>
              {open && (
                <ScanQrBoard
                  facilityId={facilityId}
                  onOpenPatient={openPatient}
                  emptyAction={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setOpen(false);
                        navigate(`/facility/${facilityId}/settings/abdm`);
                      }}
                    >
                      <Settings /> {t("abdm_qr_set_up")}
                    </Button>
                  }
                />
              )}
            </DialogContent>
          </Dialog>
        </PluginComponent>,
        document.body,
      )}
    </li>
  );
}
