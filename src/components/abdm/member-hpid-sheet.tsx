import HpidCreateWizard from "@/components/abdm/hpid-create-wizard";
import { memberHpidQueryKey } from "@/components/abdm/nhpr-shared";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";
import { memberHpidState } from "@/lib/api/registry";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

/**
 * Create an HPR ID for a facility member (facility admins), with the HPID wizard in member mode:
 * the member is present and completes the Aadhaar OTP; the new ID is linked to their account.
 * Used by the facility's Professionals card and by the member's profile page.
 */
export default function MemberHpidSheet({
  userId,
  name,
  onClose,
}: {
  userId: string;
  name: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const state = useQuery({
    queryKey: memberHpidQueryKey(userId),
    queryFn: () => memberHpidState(userId),
  });
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent size="lg">
        <SheetHeader>
          <SheetTitle>
            {t("abdm_professionals_create_title", { name })}
          </SheetTitle>
          <SheetDescription>
            {t("abdm_professionals_create_help")}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {state.data ? (
            <HpidCreateWizard
              state={state.data}
              embedded
              member={{ userId }}
              onDone={() => {
                toast.success(t("abdm_professionals_linked", { name }));
                onClose();
              }}
            />
          ) : (
            <Skeleton className="h-40 w-full" />
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
