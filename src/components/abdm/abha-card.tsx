import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";
import { abhaFileUrl } from "@/lib/api/identity";
import { useAuthedFile } from "@/hooks/use-authed-file";

/**
 * The ABHA card as the API returned it, to view and download (CRT_ABHA_114, VRFY_ABHA_404).
 * ABHA documents no content type for the card, so care_abdm_be tells it from the bytes (PNG,
 * JPEG or PDF); the download takes its extension from that. A non-KYC ABHA cannot download a
 * card: the dialog says so instead of showing a broken one.
 */

const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
};

export default function AbhaCardDialog({
  abhaId,
  kycVerified,
  open,
  onOpenChange,
}: {
  abhaId?: string;
  /** false for a non-KYC ABHA, which cannot download a card. */
  kycVerified?: boolean | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useTranslation();
  const nonKyc = kycVerified === false;
  const url = open && abhaId && !nonKyc ? abhaFileUrl(abhaId, "card") : null;
  const { file, error } = useAuthedFile(url);
  const ext = file ? (EXTENSIONS[file.type] ?? "png") : "png";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("abdm_abha_card")}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-48 items-center justify-center">
          {nonKyc ? (
            <p className="text-muted-foreground text-center text-sm">
              {t("abdm_card_non_kyc")}
            </p>
          ) : error ? (
            <p className="text-destructive text-sm">{error}</p>
          ) : file ? (
            file.type === "application/pdf" ? (
              <object
                data={file.src}
                type="application/pdf"
                aria-label={t("abdm_abha_card")}
                className="h-[70vh] w-full rounded-lg"
              />
            ) : (
              <img
                src={file.src}
                alt={t("abdm_abha_card")}
                className="max-h-[70vh] w-auto rounded-lg"
              />
            )
          ) : (
            <Skeleton className="h-64 w-full" />
          )}
        </div>
        {file && (
          <div className="flex justify-end">
            <Button asChild variant="outline" size="sm">
              <a href={file.src} download={`abha-card.${ext}`}>
                {t("abdm_download")}
              </a>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
