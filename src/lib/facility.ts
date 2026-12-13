/**
 * care_abdm_be scopes every desk call to a facility (`facility` in the body or query string).
 * The upstream screens were written for an API that read it from the path, so the adapter
 * resolves it here: the `/facility/<id>/` segment of the current URL (every CARE 3.1 facility
 * route has one), else the last facility a plug slot was rendered for (slot props carry it).
 */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const FROM_URL = new RegExp(`/facility/(${UUID})(?:/|$)`, "i");

let lastSeen: string | undefined;

/** Slots call this with the `facilityId` prop the host passes. */
export function rememberFacility(facilityId?: string | null) {
  if (facilityId) lastSeen = facilityId;
}

export function activeFacility(): string | undefined {
  return window.location.pathname.match(FROM_URL)?.[1] ?? lastSeen;
}

export class NoFacilityError extends Error {
  constructor() {
    super(
      "Open this from inside a facility: ABDM actions are facility-scoped.",
    );
    this.name = "NoFacilityError";
  }
}

export function requireFacility(explicit?: string): string {
  const id = explicit || activeFacility();
  if (!id) throw new NoFacilityError();
  return id;
}
