/**
 * The ABHA a registration form proved, kept until the new patient's page links it.
 *
 * care_abdm_be links an ABHA with `abha_number/<id>/link_patient/`, which needs the patient id,
 * and CARE's create form has none until it saves (CARE has no plugin hook that runs on save).
 * So the new patient's page offers it, and the desk confirms the link there with one click. It is
 * offered only on the patient the ABHA filled in, by the name the ABHA locked on the form and a
 * patient created after the ABHA step (`pendingLinkFor`). That match is not unique (two
 * same-name patients registered close together), which is why it is never linked without the
 * desk's confirmation.
 */
const KEY = "care_abdm_fe:pending_abha_link";
const TTL_MS = 30 * 60 * 1000; // an ABHA desk session lives 30 minutes

export type PendingAbhaLink = {
  abhaId: string;
  abhaNumber?: string;
  abhaAddress?: string;
  name?: string;
  at: number;
};

export function setPendingLink(link: Omit<PendingAbhaLink, "at"> | null) {
  try {
    if (!link) sessionStorage.removeItem(KEY);
    else
      sessionStorage.setItem(KEY, JSON.stringify({ ...link, at: Date.now() }));
  } catch {
    /* storage disabled: the desk links from the patient page by hand */
  }
}

export function getPendingLink(): PendingAbhaLink | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const link = JSON.parse(raw) as PendingAbhaLink;
    if (Date.now() - link.at > TTL_MS) {
      sessionStorage.removeItem(KEY);
      return null;
    }
    return link;
  } catch {
    return null;
  }
}

const norm = (v?: string | null) =>
  (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The pending link, if it belongs to this patient: same name as the ABHA put on the form and,
 * when CARE says when the patient was created, created after the ABHA step.
 */
export function pendingLinkFor(patient: {
  name?: string | null;
  created_date?: string | null;
}): PendingAbhaLink | null {
  const link = getPendingLink();
  if (!link || !link.name || norm(link.name) !== norm(patient.name))
    return null;
  if (patient.created_date) {
    const created = new Date(patient.created_date).getTime();
    if (Number.isFinite(created) && created < link.at - 60_000) return null;
  }
  return link;
}
