import HpidCreateWizard from "@/components/abdm/hpid-create-wizard";
import HprDocuments from "@/components/abdm/hpr-documents";
import HprLoginDialog from "@/components/abdm/hpr-login-dialog";
import HprRegisterForm from "@/components/abdm/hpr-register-form";
import MemberHpidSheet from "@/components/abdm/member-hpid-sheet";
import {
  HeroFact,
  HeroIcon,
  HeroLayers,
  heroBadge,
  heroCard,
  heroGhost,
  heroLead,
  heroMuted,
  heroSolid,
  heroTile,
} from "@/components/abdm/hero";
import {
  errorMessage,
  hprQueryKey,
  useMaster,
} from "@/components/abdm/nhpr-shared";
import PluginComponent from "@/components/common/plugin-component";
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
import { Badge } from "@/components/ui/badge";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OtpField } from "@/components/abdm/otp-field";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";
import careApi from "@/lib/careApi";
import {
  type BeProfessional,
  type BeRegistrySession,
  HPR_CARD_PATH,
  type HprState,
  formatHprNumber,
} from "@/lib/api/registry";
import { activeFacility } from "@/lib/facility";
import { mutate, query } from "@/lib/request";
import { useAuthedFile } from "@/hooks/use-authed-file";
import { cn } from "@/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  FileText,
  IdCard,
  KeyRound,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  MoreHorizontal,
  Plus,
  RefreshCw,
  ShieldCheck,
  Unlink,
  Upload,
} from "lucide-react";
import { useState } from "react";

/**
 * Slot: `UserProfileSections` (care_fe pluginTypes.ts:141-146), mounted on the user profile summary
 * (UserSummary.tsx:203-207). ADR-017 moves "My HPR ID" here from a route of its own.
 *
 * The host built a plug `userNavItems` entry into
 * `/facility/:facilityId/users/:username/<url>` with no fallback (nav-user.tsx:123-131), so the
 * menu item went to `/facility/undefined/...` outside a facility. This slot needs no facility.
 *
 * The section stays a summary card, so the profile page keeps its height. Every long flow — create
 * an HPR ID, register or update the professional profile, the documents — opens in a sheet.
 * The HPR calls act for the caller (care_abdm_be `HprRef` with no facility). On another person's
 * profile inside a facility, a facility admin sees that person's linked HPR ID instead and can link
 * or unlink one (`professional/?user=`), which care_abdm_be allows with the ABDM manage permission.
 *
 * care_abdm_be extras, in the same card language: link by HPR ID alone (no login), the HPR ID card,
 * and "Account and security" (account details, change password, contact mobile and email checks).
 */

type Sheets = "create" | "profile" | "documents" | "card" | "account" | null;

/** `camelCase` or `snake_case` from the registry, as words a reader knows. */
function humanise(key: string) {
  const words = key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What the registry answered, as a field list. Nested blocks stay behind a disclosure. */
function RegistryFacts({
  data,
  inverted,
}: {
  data: Record<string, unknown>;
  inverted?: boolean;
}) {
  const { t } = useTranslation();
  const entries = Object.entries(data).filter(
    ([, v]) => v !== null && v !== "" && v !== undefined,
  );
  const flat = entries.filter(([, v]) => typeof v !== "object");
  const nested = entries.filter(([, v]) => typeof v === "object");
  const labelClass = inverted ? heroMuted : "text-muted-foreground";
  if (!entries.length)
    return (
      <p className={cn("text-sm", labelClass)}>
        {t("abdm_hpr_professional_none")}
      </p>
    );
  return (
    <div className="grid gap-3">
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
        {flat.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className={labelClass}>{humanise(key)}</dt>
            <dd className="break-words">{String(value)}</dd>
          </div>
        ))}
      </dl>
      {nested.length > 0 && (
        <details className="text-sm">
          <summary className={cn("cursor-pointer", labelClass)}>
            {t("abdm_hpr_registry_raw")}
          </summary>
          <pre
            className={cn(
              "mt-2 max-h-80 overflow-auto rounded p-3 text-xs",
              inverted ? "bg-white/10" : "bg-muted",
            )}
          >
            {JSON.stringify(Object.fromEntries(nested), null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}

/** One way to get an HPR ID: a heading, one line of help, and its buttons. */
function HprOption({
  icon,
  title,
  help,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  help: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <p className="flex items-center gap-2 text-sm font-medium [&_svg]:size-4">
        {icon}
        {title}
      </p>
      <p className="text-muted-foreground text-xs">{help}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        {children}
      </div>
    </div>
  );
}

export default function AbdmUserProfileSection({
  user,
  isOwnProfile,
  className,
}: {
  user?: { id?: string; username: string };
  isOwnProfile: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<Sheets>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [linkOpen, setLinkOpen] = useState(false);
  const [unlinking, setUnlinking] = useState(false);

  const state = useQuery<HprState>({
    queryKey: hprQueryKey,
    queryFn: query(careApi.hprState, { silent: true }),
    enabled: isOwnProfile,
    retry: false,
  });
  const session = useMutation<HprState, unknown, "logout" | "unlink">({
    mutationFn: (action) =>
      mutate(careApi.hprSessionAction, {
        pathParams: { action },
        silent: true,
      })({}),
    onMutate: () => setError(undefined),
    onSuccess: (next) => qc.setQueryData(hprQueryKey, next),
    onError: (e) => setError(errorMessage(e, t("abdm_hpr_action_failed"))),
  });
  const info = useMutation<Record<string, unknown>, unknown, void>({
    mutationFn: () =>
      query(careApi.hprProfessionalInfo, { silent: true })({
        signal: new AbortController().signal,
      }),
    onMutate: () => setError(undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: hprQueryKey }),
    onError: (e) => setError(errorMessage(e, t("abdm_hpr_action_failed"))),
  });

  const data = state.data;
  const profile = data?.profile ?? null;
  // The category name from the registry's own list for the person's role (100 "Facility Manager"
  // under role 2; 1 "Doctor", 2 "Nurse", … under role 1; observed 2026-09-21). Before the early
  // return: a hook runs on every render.
  const categories = useMaster(
    "hpr-categories",
    { role: String(profile?.role ?? 1) },
    isOwnProfile && Boolean(profile?.categoryCode),
  );

  // Another person's profile: their linked HPR ID, for a facility admin, inside a facility only.
  if (!isOwnProfile)
    return user?.id ? (
      <MemberHprSection
        userId={user.id}
        name={user.username}
        className={className}
      />
    ) : null;

  const busy = session.isPending || info.isPending;
  const active = Boolean(data?.session.active);
  const professional =
    (profile?.professional?.info as Record<string, unknown> | undefined) ??
    null;
  const account = (profile?.account ?? {}) as Record<string, unknown>;
  const roleName =
    data?.roles.find((r) => r.code === profile?.role)?.name ?? "—";
  const categoryName =
    categories.data?.results.find((c) => c.code === profile?.categoryCode)
      ?.name ??
    (profile?.categoryCode
      ? `${t("abdm_hpr_category_code")} ${profile.categoryCode}`
      : "—");

  return (
    <PluginComponent>
      <section
        className={cn("flex flex-col gap-5 sm:flex-row", className)}
        aria-labelledby="abdm-hpr-section-heading"
      >
        <div className="sm:w-1/4">
          <div className="my-1 text-sm leading-5">
            <p id="abdm-hpr-section-heading" className="mb-2 font-semibold">
              {t("abdm_hpr_page_title")}
            </p>
            <p className="text-muted-foreground">{t("abdm_hpr_page_intro")}</p>
          </div>
        </div>

        <div className="grid gap-3 sm:w-3/4">
          {state.isLoading && <Skeleton className="h-40 w-full rounded-xl" />}
          {state.isError && (
            <Alert variant="destructive">
              <AlertDescription>{t("abdm_hpr_load_failed")}</AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {data && !profile && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <IdCard className="text-muted-foreground size-4" />
                  {t("abdm_hpr_none_title")}
                </CardTitle>
                <CardDescription>{t("abdm_hpr_none_intro")}</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <HprOption
                  icon={<Link2 />}
                  title={t("abdm_hpr_option_link")}
                  help={t("abdm_hpr_option_link_help")}
                >
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setLoginOpen(true)}
                  >
                    <LogIn className="size-4" /> {t("abdm_hpr_option_login")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setLinkOpen((o) => !o)}
                  >
                    <IdCard className="size-4" />{" "}
                    {t("abdm_hpr_option_enter_id")}
                  </Button>
                </HprOption>
                <HprOption
                  icon={<Plus />}
                  title={t("abdm_hpr_option_create")}
                  help={t("abdm_hpr_option_create_help")}
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSheet("create")}
                  >
                    <Plus className="size-4" />{" "}
                    {data.transaction
                      ? t("abdm_hpr_create_continue")
                      : t("abdm_hpr_create_new")}
                  </Button>
                  {data.transaction && (
                    <Badge variant="warning" size="sm">
                      {t(`abdm_hpid_status_${data.transaction.status}`)}
                    </Badge>
                  )}
                </HprOption>
              </CardContent>
              {linkOpen && (
                <CardContent className="border-t pt-4">
                  <LinkByIdForm onLinked={() => setLinkOpen(false)} />
                </CardContent>
              )}
            </Card>
          )}

          {profile && data && (
            /*
             * Inverted hero card (Rithvik, 2026-09-21). A linked HPR ID is an identity, so it
             * carries the same gradient as the care-context hero in the encounter ABDM tab.
             * `isolate` holds the decorative layers here; the card's `overflow-hidden` trims them.
             */
            <Card className={heroCard}>
              <HeroLayers />
              <CardHeader>
                <CardTitle className="flex items-center gap-3">
                  <HeroIcon>
                    <IdCard className="size-4.5 text-white" />
                  </HeroIcon>
                  <span className="text-base font-semibold break-all text-white">
                    {profile.name || profile.hprId}
                  </span>
                  {profile.verified && (
                    <BadgeCheck
                      className="size-4 shrink-0 text-white"
                      aria-label={t("abdm_reg_verified")}
                    />
                  )}
                  <Badge
                    variant={active ? "success" : "neutral"}
                    size="sm"
                    className={cn("ml-auto shrink-0", heroBadge)}
                  >
                    {active
                      ? t("abdm_hpr_session_active")
                      : t("abdm_hpr_session_inactive")}
                  </Badge>
                </CardTitle>
                <CardDescription className={heroLead}>
                  {t(`abdm_hpr_source_${profile.source}`)}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <HeroFact label={t("abdm_hpr_id")} mono>
                    {profile.hprId || "\u2014"}
                  </HeroFact>
                  <HeroFact label={t("abdm_hpr_id_number")} mono>
                    {profile.hprIdNumber || "\u2014"}
                  </HeroFact>
                  <HeroFact label={t("abdm_hpid_role")}>{roleName}</HeroFact>
                  <HeroFact label={t("abdm_hpid_category")}>
                    {categoryName}
                  </HeroFact>
                  <HeroFact label={t("abdm_hpr_registration_status")}>
                    {profile.registeredAt
                      ? t("abdm_hpr_registered")
                      : t("abdm_hpr_not_registered")}
                  </HeroFact>
                  {data.session.expiresAt && (
                    <HeroFact label={t("abdm_hpr_session_until")}>
                      {new Date(data.session.expiresAt).toLocaleString()}
                    </HeroFact>
                  )}
                </div>
                {Object.keys(account).length > 0 && (
                  <details className="text-sm">
                    <summary className={cn("cursor-pointer", heroMuted)}>
                      {t("abdm_hpr_account_details")}
                    </summary>
                    <div className={cn("mt-2 text-white", heroTile)}>
                      <RegistryFacts data={account} inverted />
                    </div>
                  </details>
                )}
              </CardContent>
              <CardFooter className="flex flex-wrap items-center gap-2 border-t border-white/15">
                {!active && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    className={heroSolid}
                    onClick={() => setLoginOpen(true)}
                  >
                    <LogIn className="size-4" /> {t("abdm_hpr_login")}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant={active ? "secondary" : "outline"}
                  className={active ? heroSolid : heroGhost}
                  onClick={() => setSheet("profile")}
                >
                  <FileText className="size-4" />{" "}
                  {t("abdm_hpr_registration_status")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={heroGhost}
                  onClick={() => setSheet("documents")}
                >
                  <Upload className="size-4" /> {t("abdm_hpr_documents_title")}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        className={cn("ml-auto", heroGhost)}
                        aria-label={t("abdm_hpr_more_actions")}
                        disabled={busy}
                      >
                        {busy ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <MoreHorizontal className="size-4" />
                        )}
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end" className="w-auto min-w-52">
                    <DropdownMenuItem onClick={() => setLoginOpen(true)}>
                      <LogIn /> {t("abdm_hpr_login_again")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!active}
                      onClick={() => info.mutate()}
                    >
                      <RefreshCw /> {t("abdm_hpr_refresh_info")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!active}
                      onClick={() => setSheet("card")}
                    >
                      <IdCard /> {t("abdm_reg_hpr_card")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!active}
                      onClick={() => setSheet("account")}
                    >
                      <ShieldCheck /> {t("abdm_reg_account_security")}
                    </DropdownMenuItem>
                    {active && (
                      <DropdownMenuItem
                        onClick={() => session.mutate("logout")}
                      >
                        <LogOut /> {t("abdm_hpr_logout")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => setUnlinking(true)}
                    >
                      <Unlink /> {t("abdm_hpr_unlink")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardFooter>
            </Card>
          )}
        </div>

        {/* Create an HPR ID. The Aadhaar page of the registry opens in a new tab. */}
        <Sheet
          open={sheet === "create"}
          onOpenChange={(open) => setSheet(open ? "create" : null)}
        >
          <SheetContent size="lg">
            <SheetHeader>
              <SheetTitle>{t("abdm_hpid_create_title")}</SheetTitle>
              <SheetDescription>{t("abdm_hpid_create_intro")}</SheetDescription>
            </SheetHeader>
            <SheetBody>
              {data && (
                <HpidCreateWizard
                  state={data}
                  embedded
                  onDone={() => setSheet(null)}
                />
              )}
            </SheetBody>
          </SheetContent>
        </Sheet>

        {/* The professional profile: what the registry holds, then the register or update form. */}
        <Sheet
          open={sheet === "profile"}
          onOpenChange={(open) => setSheet(open ? "profile" : null)}
        >
          <SheetContent size="xl">
            <SheetHeader>
              <SheetTitle>
                {profile?.registeredAt
                  ? t("abdm_hpr_update_title")
                  : t("abdm_hpr_register_title")}
              </SheetTitle>
              <SheetDescription>
                {t("abdm_hpr_register_intro")}
              </SheetDescription>
            </SheetHeader>
            <SheetBody className="grid gap-4">
              {!active && (
                <Alert variant="warning">
                  <AlertDescription>
                    {t("abdm_hpr_documents_need_session")}
                  </AlertDescription>
                </Alert>
              )}
              <details className="text-sm">
                <summary className="text-muted-foreground cursor-pointer">
                  {t("abdm_hpr_professional_title")}
                </summary>
                <div className="mt-2 grid gap-2">
                  {professional ? (
                    <RegistryFacts data={professional} />
                  ) : (
                    <p className="text-muted-foreground">
                      {t("abdm_hpr_professional_none")}
                    </p>
                  )}
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!active || info.isPending}
                      onClick={() => info.mutate()}
                    >
                      {info.isPending ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <RefreshCw className="size-4" />
                      )}{" "}
                      {t("abdm_hpr_refresh_info")}
                    </Button>
                  </div>
                </div>
              </details>
              {data && (
                <HprRegisterForm
                  state={data}
                  embedded
                  onDone={() => setSheet(null)}
                />
              )}
            </SheetBody>
          </SheetContent>
        </Sheet>

        {/* The certificate slots the registry holds. */}
        <Sheet
          open={sheet === "documents"}
          onOpenChange={(open) => setSheet(open ? "documents" : null)}
        >
          <SheetContent size="lg">
            <SheetHeader>
              <SheetTitle>{t("abdm_hpr_documents_title")}</SheetTitle>
              <SheetDescription>
                {t("abdm_hpr_documents_intro")}
              </SheetDescription>
            </SheetHeader>
            <SheetBody>{data && <HprDocuments state={data} />}</SheetBody>
          </SheetContent>
        </Sheet>

        <Sheet
          open={sheet === "card"}
          onOpenChange={(open) => setSheet(open ? "card" : null)}
        >
          <SheetContent size="md">
            <SheetHeader>
              <SheetTitle>{t("abdm_reg_hpr_card")}</SheetTitle>
              <SheetDescription>
                {t("abdm_reg_hpr_card_intro")}
              </SheetDescription>
            </SheetHeader>
            <SheetBody>{sheet === "card" && <HprCardImage />}</SheetBody>
          </SheetContent>
        </Sheet>

        <Sheet
          open={sheet === "account"}
          onOpenChange={(open) => setSheet(open ? "account" : null)}
        >
          <SheetContent size="lg">
            <SheetHeader>
              <SheetTitle>{t("abdm_reg_account_security")}</SheetTitle>
              <SheetDescription>
                {t("abdm_reg_account_security_intro")}
              </SheetDescription>
            </SheetHeader>
            <SheetBody>{sheet === "account" && <AccountSecurity />}</SheetBody>
          </SheetContent>
        </Sheet>

        <HprLoginDialog
          open={loginOpen}
          onOpenChange={setLoginOpen}
          pendingLogin={data?.pendingLogin ?? null}
        />
      </section>
      <UnlinkDialog
        open={unlinking}
        onOpenChange={setUnlinking}
        text={t("abdm_hpr_unlink_confirm")}
        onConfirm={() => session.mutate("unlink")}
      />
    </PluginComponent>
  );
}

/** Link an HPR ID without logging in: care_abdm_be checks it with HPR search (`professional/link/`). */
function LinkByIdForm({
  userId,
  onLinked,
}: {
  userId?: string;
  onLinked: (p: BeProfessional) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [hprId, setHprId] = useState("");
  const [error, setError] = useState<string>();
  const link = useMutation({
    mutationFn: () =>
      mutate(careApi.hprLinkId, { silent: true })({
        hpr_id: hprId.trim(),
        user: userId,
      }),
    onMutate: () => setError(undefined),
    onSuccess: (p) => {
      qc.invalidateQueries({
        queryKey: userId ? ["abdm", "member-hpr", userId] : hprQueryKey,
      });
      onLinked(p);
    },
    onError: (e) => setError(errorMessage(e, t("abdm_reg_link_failed"))),
  });
  return (
    <div className="grid gap-2 text-sm">
      <Label htmlFor={`abdm-link-hpr-${userId ?? "me"}`}>
        {t("abdm_hpr_id")}
      </Label>
      <div className="flex gap-2">
        <Input
          id={`abdm-link-hpr-${userId ?? "me"}`}
          placeholder="71-1234-5678-9012"
          value={hprId}
          onChange={(e) => setHprId(e.target.value)}
        />
        <Button
          type="button"
          size="sm"
          className="h-12 shrink-0 md:h-10"
          disabled={link.isPending || hprId.trim().length < 3}
          onClick={() => link.mutate()}
        >
          {link.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Link2 className="size-4" />
          )}
          {t("abdm_reg_link")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        {t("abdm_reg_link_by_id_help")}
      </p>
      {error && <span className="text-destructive text-xs">{error}</span>}
    </div>
  );
}

/** The HPR ID card (`hpr/profile/card/`, a PNG), fetched with the CARE token. */
function HprCardImage() {
  const { t } = useTranslation();
  const { file, error } = useAuthedFile(HPR_CARD_PATH);
  const src = file?.src;
  if (error)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {t("abdm_reg_hpr_card_failed")} {error}
        </AlertDescription>
      </Alert>
    );
  if (!src) return <Skeleton className="aspect-[1.6] w-full rounded-xl" />;
  return (
    <div className="grid gap-3">
      <img
        src={src}
        alt={t("abdm_reg_hpr_card")}
        className="w-full rounded-xl border"
      />
      <a
        href={src}
        download="hpr-card.png"
        className="text-primary text-sm underline-offset-4 hover:underline"
      >
        {t("abdm_reg_download")}
      </a>
    </div>
  );
}

/**
 * "Account and security": the masked account HPR holds (`hpr/profile/account/`), a password change,
 * and the official mobile and email checks (`hpr/contact/`). Each block reports on its own.
 */
function AccountSecurity() {
  const { t } = useTranslation();
  const account = useQuery({
    queryKey: ["abdm", "me", "hpr", "account"],
    queryFn: query(careApi.hprAccount, { silent: true }),
    retry: false,
  });
  return (
    <div className="grid gap-6 text-sm">
      <section className="grid gap-2">
        <h3 className="font-medium">{t("abdm_reg_account")}</h3>
        {account.isLoading && <Skeleton className="h-24 w-full rounded-md" />}
        {account.isError && (
          <Alert variant="warning">
            <AlertDescription>
              {errorMessage(account.error, t("abdm_reg_account_failed"))}
            </AlertDescription>
          </Alert>
        )}
        {account.data && <RegistryFacts data={account.data} />}
      </section>
      <ChangePassword />
      <ContactMobile />
      <ContactEmail />
    </div>
  );
}

function Block({
  title,
  help,
  children,
}: {
  title: string;
  help: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-3 rounded-lg border p-4">
      <div className="grid gap-0.5">
        <h3 className="font-medium">{title}</h3>
        <p className="text-muted-foreground text-xs">{help}</p>
      </div>
      {children}
    </section>
  );
}

function Outcome({ ok, error }: { ok?: string; error?: string }) {
  if (error) return <span className="text-destructive text-xs">{error}</span>;
  if (ok) return <span className="text-xs text-green-800">{ok}</span>;
  return null;
}

function ChangePassword() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [ok, setOk] = useState<string>();
  const [error, setError] = useState<string>();
  const change = useMutation({
    mutationFn: () =>
      mutate(careApi.hprChangePassword, { silent: true })({
        old_password: current,
        new_password: next,
      }),
    onMutate: () => {
      setOk(undefined);
      setError(undefined);
    },
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setOk(t("abdm_reg_password_changed"));
    },
    onError: (e) => setError(errorMessage(e, t("abdm_reg_password_failed"))),
  });
  return (
    <Block
      title={t("abdm_reg_change_password")}
      help={t("abdm_reg_password_rule")}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Input
          type="password"
          autoComplete="current-password"
          aria-label={t("abdm_reg_current_password")}
          placeholder={t("abdm_reg_current_password")}
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <Input
          type="password"
          autoComplete="new-password"
          aria-label={t("abdm_reg_new_password")}
          placeholder={t("abdm_reg_new_password")}
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
        <Button
          type="button"
          size="sm"
          className="h-12 md:h-10"
          disabled={change.isPending || !current || next.length < 8}
          onClick={() => change.mutate()}
        >
          <KeyRound className="size-4" /> {t("abdm_reg_change")}
        </Button>
      </div>
      <Outcome ok={ok} error={error} />
    </Block>
  );
}

function ContactMobile() {
  const { t } = useTranslation();
  const [mobile, setMobile] = useState("");
  const [session, setSession] = useState<BeRegistrySession | null>(null);
  const [otp, setOtp] = useState("");
  const [ok, setOk] = useState<string>();
  const [error, setError] = useState<string>();
  const send = useMutation({
    mutationFn: (again: boolean) =>
      mutate(careApi.hprContactMobileOtp, { silent: true })({ mobile, again }),
    onMutate: () => {
      setOk(undefined);
      setError(undefined);
    },
    onSuccess: setSession,
    onError: (e) => setError(errorMessage(e, t("abdm_reg_contact_failed"))),
  });
  const verify = useMutation({
    mutationFn: () =>
      mutate(careApi.hprContactVerifyMobile, { silent: true })({
        session: session?.id ?? "",
        otp,
      }),
    onMutate: () => setError(undefined),
    onSuccess: () => {
      setSession(null);
      setOtp("");
      setOk(t("abdm_reg_contact_mobile_done"));
    },
    onError: (e) => setError(errorMessage(e, t("abdm_reg_contact_failed"))),
  });
  const busy = send.isPending || verify.isPending;
  return (
    <Block
      title={t("abdm_reg_contact_mobile")}
      help={t("abdm_reg_contact_mobile_help")}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Input
          inputMode="numeric"
          maxLength={10}
          aria-label={t("abdm_reg_mobile")}
          placeholder={t("abdm_reg_mobile")}
          value={mobile}
          onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-12 md:h-10"
          disabled={busy || mobile.length !== 10}
          onClick={() => send.mutate(Boolean(session))}
        >
          {session ? t("abdm_reg_otp_resend") : t("abdm_send_otp")}
        </Button>
      </div>
      {session && (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <OtpField
            value={otp}
            onChange={setOtp}
            containerClassName="justify-start"
            onEnter={() => otp.length >= 4 && verify.mutate()}
          />
          <Button
            type="button"
            size="sm"
            className="h-12 md:h-10"
            disabled={busy || otp.length < 4}
            onClick={() => verify.mutate()}
          >
            {t("abdm_verify")}
          </Button>
        </div>
      )}
      <Outcome ok={ok} error={error} />
    </Block>
  );
}

function ContactEmail() {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [ok, setOk] = useState<string>();
  const [error, setError] = useState<string>();
  const send = useMutation({
    mutationFn: (again: boolean) =>
      mutate(careApi.hprContactEmail, { silent: true })({ email, again }),
    onMutate: () => {
      setOk(undefined);
      setError(undefined);
    },
    onSuccess: () => setSent(true),
    onError: (e) => setError(errorMessage(e, t("abdm_reg_contact_failed"))),
  });
  const verify = useMutation({
    mutationFn: () =>
      mutate(careApi.hprContactVerifyEmail, { silent: true })({ email, otp }),
    onMutate: () => setError(undefined),
    onSuccess: () => {
      setSent(false);
      setOtp("");
      setOk(t("abdm_reg_contact_email_done"));
    },
    onError: (e) => setError(errorMessage(e, t("abdm_reg_contact_failed"))),
  });
  const busy = send.isPending || verify.isPending;
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  return (
    <Block
      title={t("abdm_reg_contact_email")}
      help={t("abdm_reg_contact_email_help")}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Input
          type="email"
          aria-label={t("abdm_reg_email")}
          placeholder={t("abdm_reg_email")}
          value={email}
          onChange={(e) => setEmail(e.target.value.trim())}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-12 md:h-10"
          disabled={busy || !valid}
          onClick={() => send.mutate(sent)}
        >
          {sent ? t("abdm_reg_otp_resend") : t("abdm_send_otp")}
        </Button>
      </div>
      {sent && (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <OtpField
            value={otp}
            onChange={setOtp}
            containerClassName="justify-start"
            onEnter={() => otp.length >= 4 && verify.mutate()}
          />
          <Button
            type="button"
            size="sm"
            className="h-12 md:h-10"
            disabled={busy || otp.length < 4}
            onClick={() => verify.mutate()}
          >
            {t("abdm_verify")}
          </Button>
        </div>
      )}
      <Outcome ok={ok} error={error} />
    </Block>
  );
}

/**
 * Another member's HPR ID, on their profile inside a facility. care_abdm_be answers it only to a
 * facility admin (ABDM manage permission); for anyone else the section stays away.
 */
function MemberHprSection({
  userId,
  name,
  className,
}: {
  userId: string;
  /** The member's username, for the create sheet's title. */
  name?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  // The URL's facility only: a remembered one would act with a facility this page is not about.
  const facility = /\/facility\/([0-9a-f-]{36})(?:\/|$)/i.exec(
    window.location.pathname,
  )?.[1];
  const key = ["abdm", "member-hpr", userId];
  const record = useQuery<BeProfessional | null>({
    queryKey: key,
    queryFn: query(careApi.professionalFor, {
      pathParams: { user: userId },
      queryParams: { facility: facility ?? activeFacility() ?? "" },
      silent: true,
    }),
    enabled: Boolean(facility),
    retry: false,
  });
  const [error, setError] = useState<string>();
  const [linkOpen, setLinkOpen] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [creating, setCreating] = useState(false);
  const unlink = useMutation({
    mutationFn: () =>
      mutate(careApi.professionalUnlinkFor, { silent: true })({ user: userId }),
    onMutate: () => setError(undefined),
    onSuccess: () => qc.setQueryData(key, null),
    onError: (e) => setError(errorMessage(e, t("abdm_hpr_action_failed"))),
  });
  if (!facility || record.isLoading || record.isError) return null;
  const p = record.data;
  return (
    <PluginComponent>
      <section className={cn("flex flex-col gap-5 sm:flex-row", className)}>
        <div className="sm:w-1/4">
          <div className="my-1 text-sm leading-5">
            <p className="mb-2 font-semibold">{t("abdm_reg_member_title")}</p>
            <p className="text-muted-foreground">
              {t("abdm_reg_member_intro")}
            </p>
          </div>
        </div>
        <div className="grid gap-3 sm:w-3/4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <IdCard className="text-muted-foreground size-4" />
                {p ? p.name || p.hpr_address : t("abdm_reg_member_none")}
                {p?.verified && (
                  <Badge variant="success" size="sm" className="ml-auto">
                    {t("abdm_reg_verified")}
                  </Badge>
                )}
              </CardTitle>
              {p && (
                <CardDescription className="font-mono">
                  {[p.hpr_address, formatHprNumber(p.hpr_id)]
                    .filter(Boolean)
                    .join(" · ")}
                </CardDescription>
              )}
            </CardHeader>
            <CardContent className="grid gap-2">
              {p ? (
                <p className="text-muted-foreground text-xs">
                  {t(`abdm_hpr_source_${p.source || "linked"}`)}
                </p>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <HprOption
                      icon={<Link2 />}
                      title={t("abdm_hpr_option_link")}
                      help={t("abdm_hpr_option_link_member_help")}
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant={linkOpen ? "default" : "outline"}
                        onClick={() => setLinkOpen((o) => !o)}
                      >
                        <IdCard className="size-4" />{" "}
                        {t("abdm_hpr_option_enter_id")}
                      </Button>
                    </HprOption>
                    <HprOption
                      icon={<Plus />}
                      title={t("abdm_hpr_option_create")}
                      help={t("abdm_hpr_option_create_member_help")}
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setCreating(true)}
                      >
                        <Plus className="size-4" /> {t("abdm_hpr_create_new")}
                      </Button>
                    </HprOption>
                  </div>
                  {linkOpen && (
                    <LinkByIdForm
                      userId={userId}
                      onLinked={(next) => {
                        setLinkOpen(false);
                        qc.setQueryData(key, next);
                      }}
                    />
                  )}
                </>
              )}
              {error && (
                <span className="text-destructive text-xs">{error}</span>
              )}
            </CardContent>
            {p && (
              <CardFooter className="border-t">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-auto"
                  disabled={unlink.isPending}
                  onClick={() => setUnlinking(true)}
                >
                  <Unlink className="size-4" /> {t("abdm_hpr_unlink")}
                </Button>
              </CardFooter>
            )}
          </Card>
        </div>
      </section>
      {creating && (
        <MemberHpidSheet
          userId={userId}
          name={name ?? ""}
          onClose={() => {
            setCreating(false);
            qc.invalidateQueries({ queryKey: key });
          }}
        />
      )}
      <UnlinkDialog
        open={unlinking}
        onOpenChange={setUnlinking}
        text={t("abdm_reg_member_unlink_confirm")}
        onConfirm={() => unlink.mutate()}
      />
    </PluginComponent>
  );
}

function UnlinkDialog({
  open,
  onOpenChange,
  text,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  text: string;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("abdm_hpr_unlink")}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("abdm_cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {t("abdm_hpr_unlink")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
