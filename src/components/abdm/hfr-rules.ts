/** NHA's field rules for the HFR registration form (HFR-010 to HFR-037), checked before any call. */

type Json = Record<string, unknown>;

const text = (value: unknown) => String(value ?? "").trim();

const NAME_RE = /^[A-Za-z][A-Za-z0-9 ]{4,}$/;
const ADDRESS_RE = /^[A-Za-z0-9 .\-,/()_]+$/;
const PINCODE_RE = /^\d{6}$/;
const COORDINATE_RE = /^-?\d{1,3}\.\d{1,6}$/;
const ALL_DAY = "24*7";

const coordinateOk = (value: unknown, limit: number) =>
  COORDINATE_RE.test(text(value)) && Math.abs(Number(text(value))) <= limit;

export const HFR_ID_RE = /^IN[A-Za-z0-9]{10}$/i;

/** Facility types that give no type of service (HFR-037). */
export const SERVICE_EXEMPT_RE =
  /pharmacy|blood\s*bank|diagnostic|imaging|cath|dialysis/i;

const to24 = (value: string) => {
  const m = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(value.trim());
  if (!m) return "";
  const hour = (Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${m[2]}`;
};

const to12 = (value: string) => {
  if (!value) return "";
  const [hour, minute] = value.split(":");
  const h = Number(hour);
  return `${h % 12 || 12}:${minute} ${h < 12 ? "AM" : "PM"}`;
};

/** `9:00 AM - 5:00 PM` or `24*7`, as the two time inputs and the all-day tick. */
export function readHours(hours: unknown) {
  const value = text(hours);
  if (value === ALL_DAY) return { allDay: true, from: "", to: "" };
  const [from = "", to = ""] = value.split(/\s*-\s*/);
  return { allDay: false, from: to24(from), to: to24(to) };
}

export function writeHours(from: string, to: string, allDay = false) {
  return allDay ? ALL_DAY : `${to12(from)} - ${to12(to)}`;
}

/** Locale keys of the broken rules, by field id. Empty when the step can be sent. */
export function basicProblems(basic: Json, facilityTypeName: string) {
  const address = (basic.facilityAddressDetails as Json) ?? {};
  const timings = (basic.timingsOfFacility as Json[]) ?? [];
  const out: Record<string, string> = {};
  const need = (id: string, value: unknown) => {
    if (!text(value)) out[id] = "abdm_hfr_rule_required";
  };

  if (!NAME_RE.test(text(basic.facilityName)))
    out["b-name"] = "abdm_hfr_rule_name";
  need("b-own", basic.ownershipCode);
  if (basic.ownershipCode === "G") {
    need("b-own2", basic.ownershipSubTypeCode);
    if (basic.ownershipSubTypeCode === "C")
      need("b-own3", basic.ownershipSubTypeCode2);
  }
  need("b-som", basic.systemOfMedicineCode);
  need("b-type", basic.facilityTypeCode);
  need("b-sub", basic.facilitySubType);
  if (!SERVICE_EXEMPT_RE.test(facilityTypeName))
    need("b-tos", basic.typeOfServiceCode);
  need("b-ops", basic.facilityOperationalStatus);
  need("b-state", address.stateLGDCode);
  need("b-district", address.districtLGDCode);
  need("b-subd", address.subDistrictLGDCode);
  if (!PINCODE_RE.test(text(address.pincode)))
    out["b-pin"] = "abdm_hfr_rule_pincode";
  if (!ADDRESS_RE.test(text(address.addressLine1)))
    out["b-a1"] = "abdm_hfr_rule_address";
  if (
    text(address.addressLine2) &&
    !ADDRESS_RE.test(text(address.addressLine2))
  )
    out["b-a2"] = "abdm_hfr_rule_address";
  if (!coordinateOk(address.latitude, 90))
    out["b-lat"] = "abdm_hfr_rule_latitude";
  if (!coordinateOk(address.longitude, 180))
    out["b-lon"] = "abdm_hfr_rule_longitude";
  if (basic.facilityOperationalStatus === "F" && !timings.length)
    out["b-days"] = "abdm_hfr_rule_days";
  else if (
    timings.some((row) => {
      const hours = readHours(row.openingHours);
      return !hours.allDay && !(hours.from && hours.to);
    })
  )
    out["b-days"] = "abdm_hfr_rule_hours";
  return out;
}
