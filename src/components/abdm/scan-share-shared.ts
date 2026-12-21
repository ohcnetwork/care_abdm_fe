import {
  type ScanShareCounter,
  type ScanShareResourceType,
  scanShareRoutes,
} from "@/lib/api/identity";
import { query } from "@/lib/request";
import { useQuery } from "@tanstack/react-query";

export const counterKeys = (facilityId: string) =>
  ["abdm", "scan-share", "counters", facilityId] as const;

export function useCounters(facilityId: string, enabled = true) {
  return useQuery({
    queryKey: counterKeys(facilityId),
    queryFn: query(scanShareRoutes.listCounters, {
      queryParams: { facility: facilityId },
      silent: true,
    }),
    enabled,
    retry: false,
  });
}

export type CounterGroup = {
  key: string;
  type: ScanShareResourceType;
  name: string;
  counters: ScanShareCounter[];
};

/** Healthcare services first, then locations; each by name, its QRs by code. */
export function groupCounters(counters: ScanShareCounter[]): CounterGroup[] {
  const groups = new Map<string, CounterGroup>();
  for (const counter of counters) {
    const key = `${counter.resource.type}:${counter.resource.id ?? ""}`;
    const group = groups.get(key) ?? {
      key,
      type: counter.resource.type,
      name: counter.resource.name,
      counters: [],
    };
    group.counters.push(counter);
    groups.set(key, group);
  }
  const order = (type: ScanShareResourceType) =>
    type === "healthcare_service" ? 0 : 1;
  return [...groups.values()].sort(
    (a, b) => order(a.type) - order(b.type) || a.name.localeCompare(b.name),
  );
}

export function resourceTypeLabel(
  type: ScanShareResourceType,
  t: (key: string) => string,
) {
  return type === "healthcare_service"
    ? t("abdm_qr_healthcare_service")
    : t("abdm_qr_location");
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] ?? c,
  );
}

export function printCounter(
  counter: ScanShareCounter,
  svgId: string,
  title: string,
) {
  const svg = document.getElementById(svgId)?.outerHTML;
  if (!svg) return;
  const w = window.open("", "_blank", "width=480,height=680");
  if (!w) return;
  const label = escapeHtml(counter.name || counter.code);
  w.document.write(
    `<html><head><title>${label}</title></head><body style="font-family:sans-serif;text-align:center;padding:32px">` +
      `<h2>${escapeHtml(title)}</h2>${svg}` +
      `<p style="font-size:22px;margin:16px 0 4px"><b>${escapeHtml(counter.resource.name)}</b></p>` +
      `<p style="font-size:18px;margin:0">${label}</p>` +
      `<p style="color:#666">${escapeHtml(counter.hip_id ?? "")} · ${escapeHtml(counter.code)}</p></body></html>`,
  );
  w.document.close();
  w.focus();
  w.print();
}
