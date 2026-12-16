import HpidCreateWizard from "@/components/abdm/hpid-create-wizard";
import {
  errorMessage,
  memberHpidQueryKey,
} from "@/components/abdm/nhpr-shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useTranslation } from "@/hooks/use-translation";
import careApi from "@/lib/careApi";
import {
  type FacilityProfessional,
  type FacilityProfessionalStatus,
  memberHpidState,
} from "@/lib/api/registry";
import { mutate, query } from "@/lib/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  IdCard,
  Link2,
  MoreHorizontal,
  Plus,
  Stethoscope,
  Unlink,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const STATUS_VARIANT: Record<
  FacilityProfessionalStatus,
  "success" | "warning" | "info" | "neutral"
> = {
  active: "success",
  expired: "warning",
  linked: "info",
  not_linked: "neutral",
};

/**
 * The facility's members and their HPR IDs, for the facility admin. Each row's ⋯ menu links an
 * existing HPR ID (checked with HPR), creates one (the member completes the Aadhaar OTP), or
 * unlinks it.
 */
export default function FacilityProfessionalsCard({
  facilityId,
}: {
  facilityId: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const key = ["abdm", "facility-professionals", facilityId];
  const members = useQuery<FacilityProfessional[]>({
    queryKey: key,
    queryFn: query(careApi.facilityProfessionals, {
      pathParams: { facilityId },
      silent: true,
    }),
    retry: false,
  });
  const [filter, setFilter] = useState("");
  const [linking, setLinking] = useState<FacilityProfessional | null>(null);
  const [creating, setCreating] = useState<FacilityProfessional | null>(null);
  const [unlinking, setUnlinking] = useState<FacilityProfessional | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: key });

  const rows = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (members.data ?? []).filter(
      (m) =>
        !needle ||
        [
          m.user.name,
          m.user.username,
          m.professional?.hpr_id ?? "",
          m.professional?.hpr_address ?? "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle),
    );
  }, [members.data, filter]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Stethoscope className="size-5" />
          {t("abdm_professionals_title")}
        </CardTitle>
        <CardDescription>{t("abdm_professionals_help")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {members.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : members.isError ? (
          <p className="text-destructive text-sm">
            {errorMessage(members.error, t("abdm_professionals_failed"))}
          </p>
        ) : (
          <>
            <Input
              className="sm:max-w-xs"
              placeholder={t("abdm_professionals_filter")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            {rows.length === 0 ? (
              <p className="text-muted-foreground py-6 text-center text-sm">
                {t("abdm_professionals_none")}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("abdm_professionals_member")}</TableHead>
                      <TableHead>{t("abdm_professionals_hpr_id")}</TableHead>
                      <TableHead>{t("abdm_professionals_status")}</TableHead>
                      <TableHead className="w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((m) => (
                      <TableRow key={m.user.id}>
                        <TableCell>
                          <div className="font-medium">{m.user.name}</div>
                          <div className="text-muted-foreground text-xs">
                            {m.user.username}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-sm">
                          {m.professional?.hpr_id ?? "—"}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={STATUS_VARIANT[m.status]}
                            title={t(`abdm_hpr_status_${m.status}_help`)}
                          >
                            {t(`abdm_hpr_status_${m.status}`)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={t("abdm_more_actions")}
                                />
                              }
                            >
                              <MoreHorizontal />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {m.status === "not_linked" ? (
                                <>
                                  <DropdownMenuItem
                                    onClick={() => setLinking(m)}
                                  >
                                    <Link2 /> {t("abdm_professionals_link")}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => setCreating(m)}
                                  >
                                    <Plus /> {t("abdm_professionals_create")}
                                  </DropdownMenuItem>
                                </>
                              ) : (
                                <DropdownMenuItem
                                  className="text-destructive"
                                  onClick={() => setUnlinking(m)}
                                >
                                  <Unlink /> {t("abdm_professionals_unlink")}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </CardContent>

      {linking && (
        <LinkDialog
          member={linking}
          onClose={() => setLinking(null)}
          onDone={reload}
        />
      )}
      {creating && (
        <CreateSheet
          member={creating}
          onClose={() => {
            setCreating(null);
            reload();
          }}
        />
      )}
      {unlinking && (
        <UnlinkDialog
          member={unlinking}
          onClose={() => setUnlinking(null)}
          onDone={reload}
        />
      )}
    </Card>
  );
}

/** Link the member's existing HPR ID (number or address), checked with HPR search. */
function LinkDialog({
  member,
  onClose,
  onDone,
}: {
  member: FacilityProfessional;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [hprId, setHprId] = useState("");
  const link = useMutation({
    mutationFn: mutate(careApi.hprLinkId, { silent: true }),
    onSuccess: () => {
      toast.success(t("abdm_professionals_linked", { name: member.user.name }));
      onDone();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t("abdm_professionals_link_title", { name: member.user.name })}
          </DialogTitle>
          <DialogDescription>
            {t("abdm_professionals_link_help")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="abdm-member-hpr">
            {t("abdm_professionals_hpr_id")}
          </Label>
          <Input
            id="abdm-member-hpr"
            value={hprId}
            placeholder="71-XXXX-XXXX-XXXX or name@hpr.abdm"
            onChange={(e) => setHprId(e.target.value)}
          />
          {link.error && (
            <p className="text-destructive text-sm">
              {errorMessage(link.error, t("abdm_professionals_link_failed"))}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("abdm_cancel")}
          </Button>
          <Button
            type="button"
            disabled={!hprId.trim() || link.isPending}
            onClick={() =>
              link.mutate({ hpr_id: hprId.trim(), user: member.user.id })
            }
          >
            <IdCard /> {t("abdm_professionals_link")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Create an HPR ID for the member with the HPID wizard (the member completes the Aadhaar OTP). */
function CreateSheet({
  member,
  onClose,
}: {
  member: FacilityProfessional;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const state = useQuery({
    queryKey: memberHpidQueryKey(member.user.id),
    queryFn: () => memberHpidState(member.user.id),
  });
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent size="lg">
        <SheetHeader>
          <SheetTitle>
            {t("abdm_professionals_create_title", { name: member.user.name })}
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
              member={{ userId: member.user.id }}
              onDone={() => {
                toast.success(
                  t("abdm_professionals_linked", { name: member.user.name }),
                );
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

function UnlinkDialog({
  member,
  onClose,
  onDone,
}: {
  member: FacilityProfessional;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const unlink = useMutation({
    mutationFn: mutate(careApi.professionalUnlinkFor, { silent: true }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("abdm_professionals_unlink")}</DialogTitle>
          <DialogDescription>
            {t("abdm_professionals_unlink_help", {
              name: member.user.name,
              hpr: member.professional?.hpr_id ?? "",
            })}
          </DialogDescription>
        </DialogHeader>
        {unlink.error && (
          <p className="text-destructive text-sm">
            {errorMessage(unlink.error, t("abdm_error_generic"))}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("abdm_cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={unlink.isPending}
            onClick={() => unlink.mutate({ user: member.user.id })}
          >
            {t("abdm_professionals_unlink")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
