import { type ComponentType, Suspense, lazy } from "react";
import { rememberFacility } from "@/lib/facility";
import { Network } from "lucide-react";
// Static: an override renders inside the host tree with no Suspense boundary of its own.
import AddFacilitySheetOverride from "@/components/abdm/add-facility-sheet-override";

// Slot names must match care_fe/src/pluginTypes.ts `SupportedPluginComponents`
// (read 2026-09-09). Host mount points:
//   FacilityHomeActions                     FacilityHome
//   PatientRegistrationForm                 PatientRegistration.tsx:410
//   PatientDetailsTabDemographyGeneralInfo  PatientDetailsTab/Demography.tsx:172
//   PatientHomeActions                      PatientProfile.tsx:177
//   PatientSearchActions                    PatientIndex.tsx:259
//   EncounterActions                        summary-panel-actions.tab.tsx:95
//   EncounterOverviewTop                    pages/Encounters/tabs/overview.tsx:56
//   UserProfileSections                     Users/UserSummary.tsx:203
/**
 * care_abdm_be scopes every call to a facility. A slot learns it from the `facilityId` prop the
 * host passes (or the facility object some slots get); the API adapter falls back to it when
 * the URL has no `/facility/<id>/` segment (organization pages, admin).
 */
function slot<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
) {
  return lazy(async () => {
    const { default: Inner } = await load();
    const Wrapped = (props: P) => {
      const p = props as {
        facilityId?: string;
        facility?: { id?: string };
        encounter?: { facility?: { id?: string } };
      };
      rememberFacility(
        p.facilityId ?? p.facility?.id ?? p.encounter?.facility?.id,
      );
      return <Inner {...props} />;
    };
    return { default: Wrapped };
  });
}

const AbdmFacilitySetupPage = lazy(
  () => import("@/components/abdm/facility-setup-page"),
);
const AbdmAdminDashboard = lazy(
  () => import("@/components/abdm/admin-dashboard"),
);
const AbdmHfrOnboardingWizard = lazy(
  () => import("@/components/abdm/hfr-onboarding-wizard"),
);
const AbdmAddFacilityWizard = lazy(
  () => import("@/components/abdm/add-facility-wizard"),
);
const AbdmDeveloperPage = lazy(
  () => import("@/components/abdm/dev/developer-page"),
);

const manifest = {
  plugin: "care-abdm-fe",
  routes: {
    // The host merges plug routes into its router
    // (care_fe/src/Routers/AppRouter.tsx:104-115) and host routes win on a
    // collision. This path stays clear of /facility/:facilityId/settings*,
    // which the host claims. The host does not wrap a route node in Suspense,
    // so the lazy page carries its own boundary.
    "/facility/:facilityId/abdm/setup": ({
      facilityId,
    }: {
      facilityId: string;
    }) => (
      <Suspense fallback={null}>
        <AbdmFacilitySetupPage facilityId={facilityId} />
      </Suspense>
    ),
    // Instance level: the bridge is 1 per clientId. The host appends plug
    // adminNavItems after its own admin links (admin-nav.tsx:104).
    "/admin/abdm": () => (
      <Suspense fallback={null}>
        <AbdmAdminDashboard />
      </Suspense>
    ),
    // ADR-015 (M4). The HFR onboarding wizard stays outside the host's
    // /facility/:facilityId/settings* prefix, like the setup page.
    "/facility/:facilityId/abdm/hfr/register": ({
      facilityId,
    }: {
      facilityId: string;
    }) => (
      <Suspense fallback={null}>
        <AbdmHfrOnboardingWizard facilityId={facilityId} />
      </Suspense>
    ),
    // ADR-016: "Add a facility", from the ABDM admin dashboard or the organization facilities page
    // (the AddFacilitySheet override). `?organization=<id>` is optional context for the geo picker.
    "/abdm/facilities/new": () => (
      <Suspense fallback={null}>
        <AbdmAddFacilityWizard />
      </Suspense>
    ),
    // ADR-018: the developer explorer. An app route, so any authenticated user reaches it when
    // ABDM_DEVELOPER_MODE=true; the page itself says so when the flag is off. `?tab=&exchange=&…`.
    "/abdm/developer": () => (
      <Suspense fallback={null}>
        <AbdmDeveloperPage />
      </Suspense>
    ),
  },
  // ADR-016: replace the host's "Add facility" sheet with the wizard entry. Needs the host build
  // variable REACT_MFE_REGISTERED_COMPONENTS to name AddFacilitySheet (care_fe
  // docs/care-apps-plugin-overrides.md); otherwise the host keeps its own sheet.
  overrides: [
    {
      component: "AddFacilitySheet",
      replacement: AddFacilitySheetOverride,
      description:
        "ABDM: every new facility passes the registry choice (Add a facility wizard).",
    },
  ],
  // ADR-017: "My HPR ID" is a section of the user profile page, not a route. The host builds a
  // `userNavItems` entry into `/facility/:facilityId/users/:username/<url>` with no fallback
  // (care_fe nav-user.tsx:123-131), so outside a facility that link went to `/facility/undefined/`.
  adminNavItems: [
    {
      name: "ABDM",
      url: "/admin/abdm",
      icon: <Network />,
    },
  ],
  // Host slot `encounterTabs` (EncounterShow.tsx:80,192-200). The host owns the tab label
  // `ENCOUNTER_TAB__abdm` ("ABDM Records") and the route `.../encounter/:encounterId/abdm`.
  encounterTabs: {
    abdm: slot(() => import("@/components/abdm/encounter-tab")),
  },
  components: {
    FacilityHomeActions: slot(
      () => import("@/components/abdm/facility-home-actions"),
    ),
    PatientRegistrationForm: slot(
      () => import("@/components/abdm/patient-registration-form"),
    ),
    PatientDetailsTabDemographyGeneralInfo: slot(
      () => import("@/components/abdm/patient-abha-panel"),
    ),
    PatientSearchActions: slot(
      () => import("@/components/abdm/patient-search-actions"),
    ),
    EncounterActions: slot(() => import("@/components/abdm/encounter-actions")),
    EncounterOverviewTop: slot(
      () => import("@/components/abdm/encounter-overview-top"),
    ),
    // ADR-017: the HPR section of the user profile summary (UserSummary.tsx:203-207).
    UserProfileSections: slot(
      () => import("@/components/abdm/user-profile-hpr-section"),
    ),
  },
} as const;

export default manifest;
