import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { Network } from "lucide-react";
import { Link, usePath } from "raviger";
import type { ComponentType } from "react";

/**
 * Override of the host's `FacilitySettingsNav` (care_fe
 * components/ui/sidebar/facility/settings/facility-settings-nav.tsx): the facility settings
 * sidebar, rendered as the host draws it (`__base`), with an ABDM item after it that opens
 * /facility/:id/settings/abdm. Nothing in the host changes: care_fe passes `__base` to every
 * override (lib/override/register.ts) and catches an override that throws, falling back to the
 * base nav.
 *
 * The deployment lists `FacilitySettingsNav` in `REACT_MFE_REGISTERED_COMPONENTS`; otherwise the
 * host renders its own nav and ABDM stays reachable from the facility's Configurations menu.
 *
 * The item copies the host's sidebar markup and classes (`ul[data-sidebar=menu]`,
 * `sidebarMenuButtonVariants`) so it looks and collapses like the core items. Those classes are
 * the host's own, already in its stylesheet.
 */
export default function AbdmSettingsNavOverride({
  __base: Base,
}: {
  __base?: ComponentType;
}) {
  const { t } = useTranslation();
  const path = usePath() ?? "";
  const facilityId = path.match(/^\/facility\/([^/]+)/)?.[1];
  const href = facilityId ? `/facility/${facilityId}/settings/abdm` : "";
  const active = !!href && path.startsWith(href);

  return (
    <>
      {Base && <Base />}
      {href && (
        <>
          <div
            role="separator"
            className="bg-sidebar-border mx-3 my-1 h-px group-data-[collapsible=icon]:mx-2"
          />
          <div
            data-sidebar="group"
            className="relative flex w-full min-w-0 flex-col p-2"
          >
            <ul
              data-sidebar="menu"
              className="flex w-full min-w-0 flex-col gap-1"
            >
              <li data-sidebar="menu-item" className="group/menu-item relative">
                <Link
                  href={href}
                  basePath="/"
                  data-sidebar="menu-button"
                  data-active={active}
                  aria-current={active ? "page" : undefined}
                  title={t("abdm_settings_nav")}
                  className={cn(
                    "peer/menu-button group/menu-button relative flex min-h-11 w-full items-center gap-2 overflow-hidden rounded-md px-2.5 py-2 text-left text-base outline-hidden md:min-h-10 md:text-sm",
                    "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2",
                    "group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2!",
                    "[&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate",
                    active &&
                      "bg-background text-primary ring-primary-800/20 after:bg-primary-600 font-medium shadow ring-1 after:absolute after:top-1/2 after:right-0 after:h-6 after:w-1 after:-translate-y-1/2 after:rounded-l-full after:content-['']",
                  )}
                >
                  <Network />
                  <span>{t("abdm_settings_nav")}</span>
                </Link>
              </li>
            </ul>
          </div>
        </>
      )}
    </>
  );
}
