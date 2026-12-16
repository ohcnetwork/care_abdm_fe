import { photoToJpegBase64 } from "@/components/abdm/profile-photo-shared";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { Camera, ImageUp, X } from "lucide-react";
import { useRef, useState } from "react";

export type PhotoChoice = { mode: "keep" } | { mode: "new"; base64: string };

/**
 * The profile photo of an ABHA update: keep the account's current photo (care_abdm_be reads it
 * from ABDM at save time and sends it back) or a new one, taken with the device camera or picked
 * from a file.
 */
export default function ProfilePhotoPicker({
  value,
  onChange,
}: {
  value: PhotoChoice;
  onChange: (value: PhotoChoice) => void;
}) {
  const { t } = useTranslation();
  const camera = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");

  const pick = async (list: FileList | null) => {
    const chosen = list?.[0];
    if (!chosen) return;
    setError("");
    try {
      onChange({ mode: "new", base64: await photoToJpegBase64(chosen) });
    } catch {
      setError(t("abdm_photo_unreadable"));
    }
  };

  return (
    <div className="grid gap-1.5">
      <Label>{t("abdm_profile_photo")}</Label>
      <div className="flex flex-wrap gap-1">
        <Button
          type="button"
          size="xs"
          variant={value.mode === "keep" ? "default" : "outline"}
          onClick={() => onChange({ mode: "keep" })}
        >
          {t("abdm_photo_keep_current")}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => camera.current?.click()}
        >
          <Camera /> {t("abdm_photo_take")}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => file.current?.click()}
        >
          <ImageUp /> {t("abdm_photo_upload")}
        </Button>
      </div>
      {/* `capture` opens the camera on phones and tablets; on a desktop it falls back to a file. */}
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={file}
        type="file"
        accept="image/jpeg,image/png"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = "";
        }}
      />
      {value.mode === "new" ? (
        <div className="flex items-center gap-2">
          <img
            src={`data:image/jpeg;base64,${value.base64}`}
            alt={t("abdm_profile_photo")}
            className="size-16 rounded-md border object-cover"
          />
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t("abdm_photo_remove")}
            onClick={() => onChange({ mode: "keep" })}
          >
            <X />
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">
          {t("abdm_photo_keep_help")}
        </p>
      )}
      {error && <p className={cn("text-destructive text-xs")}>{error}</p>}
    </div>
  );
}
