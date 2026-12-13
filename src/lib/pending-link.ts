/**
 * The ABHA a registration form proved, kept until the new patient's page links it.
 *
 * care_abdm_be links an ABHA with `abha_number/<id>/link_patient/`, which needs the patient id,
 * and CARE's create form has none until it saves. The form also writes
 * `extensions.abdm.abha` (CARE drops extension namespaces nobody registered), so a backend
 * extension handler can link on save; until one exists, the patient page offers this ABHA with
 * one click. Nothing is linked without the desk confirming it.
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
