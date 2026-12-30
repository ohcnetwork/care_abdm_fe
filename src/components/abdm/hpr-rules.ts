/** NHA's field rules for the professional registration (HPR-026 to HPR-076), checked before any call. */

type Json = Record<string, unknown>;

export type Attachment = { fileType: string; data: string };
export type Choice = { code: string; name: string };

/**
 * The registry publishes no list for these three. The documented request sends "1" for the
 * salutation and the work status and a word for the reason, so the codes below follow the order in
 * which ABDM lists the options. Not confirmed by ABDM: change them here if it answers otherwise.
 */
export const SALUTATIONS: Choice[] = [
  { code: "1", name: "Dr." },
  { code: "2", name: "Mr." },
  { code: "3", name: "Ms." },
];
export const WORK_STATUS = {
  government: "1",
  private: "2",
  both: "3",
} as const;
export const REASONS_NOT_WORKING = [
  "Retired",
  "Higher studies",
  "On leave",
  "Looking for work",
];

/**
 * HPR refuses a doctor without a speciality but publishes no list of them, so the form offers the
 * facility registry's, which names the system of medicine by its own code. The sandbox refused its
 * code for General Medicine ("M-S1", 2026-12-29), so ABDM still has to name the values it takes.
 */
const SPECIALITY_SYSTEMS: [prefix: string, code: string][] = [
  ["modern", "M"],
  ["dent", "D"],
  ["ayurved", "A"],
  ["unani", "UN"],
  ["siddha", "SD"],
  ["sowa", "SR"],
  ["homeo", "H"],
  ["yoga", "YN"],
  ["naturo", "YN"],
  ["physio", "P"],
];
export const specialitySystem = (system: string) =>
  SPECIALITY_SYSTEMS.find(([prefix]) =>
    system.toLowerCase().startsWith(prefix),
  )?.[1] ?? "";
export const specialityOf = (form: Json) =>
  text((form.specialities as Json[] | undefined)?.[0]?.speciality);
export const toSpecialities = (speciality: string) => [
  { speciality, subSpecialities: "" },
];

export const FILE_TYPES = ["pdf", "png", "jpeg", "jpg"];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export const EMPTY_DECLARATION: Json = {
  facilityId: "",
  facilityName: "",
  facilityAddress: "",
  facilityPincode: "",
  state: "",
  district: "",
  facilityType: "",
  facilityDepartment: "",
  facilityDesignation: "",
  ministry: { ministry: "" },
};

const text = (value: unknown) => String(value ?? "").trim();
const attached = (value: unknown) =>
  typeof value === "string"
    ? Boolean(value)
    : Boolean((value as Attachment | undefined)?.data);

export const fileType = (name: string) =>
  (name.split(".").pop() ?? "").toLowerCase();

/** The locale key of what is wrong with a picked file, or undefined. */
export function fileProblem(
  file: { name: string; size: number },
  types: string[] = FILE_TYPES,
) {
  if (!types.includes(fileType(file.name)))
    return types.includes("pdf")
      ? "abdm_hpr_rule_file_type"
      : "abdm_hpr_rule_image_type";
  if (file.size > MAX_FILE_BYTES) return "abdm_hpr_rule_file_size";
  return undefined;
}

export const needsWorkProof = (work: Json) =>
  work.currentlyWorking === "1" &&
  (work.chooseWorkStatus === WORK_STATUS.government ||
    work.chooseWorkStatus === WORK_STATUS.both);

/** Locale keys of the broken rules, by field id. Empty when the profile can be sent. */
export function professionalProblems(form: Json) {
  const personal = (form.personalInformation as Json) ?? {};
  const academic = (form.registrationAcademic as Json) ?? {};
  const work = (form.currentWorkDetails as Json) ?? {};
  const declaration = (work.facilityDeclarationData as Json) ?? {};
  const today = new Date().toISOString().slice(0, 10);
  const out: Record<string, string> = {};
  const need = (id: string, ok: unknown) => {
    if (!ok) out[id] = "abdm_hpr_rule_required";
  };

  need("p-sal", text(personal.salutation));
  need("p-first", text(personal.firstName));
  need("p-nat", text(personal.nationality));
  need("p-lang", text(personal.languagesSpoken));
  need("a-kyc", text(form.addressAsPerKYC));
  need("ra-cat", text(academic.category));
  if (form.healthProfessionalType === "doctor")
    need("ra-spec", specialityOf(form));

  ((academic.registrationData as Json[]) ?? []).forEach((reg, ri) => {
    const r = `r${ri}`;
    need(`${r}-catid`, text(reg.categoryId));
    need(`${r}-council`, text(reg.registeredWithCouncil));
    need(`${r}-num`, text(reg.registrationNumber));
    need(`${r}-date`, text(reg.registrationDate));
    if (text(reg.registrationDate) > today)
      out[`${r}-date`] = "abdm_hpr_rule_future";
    if (reg.isPermanentOrRenewable === "Renewable")
      need(`${r}-due`, text(reg.renewableDueDate));
    need(`${r}-cert`, attached(reg.registrationCertificate));
    need(`${r}-diff`, text(reg.isNameDifferentInCertificate));
    if (reg.isNameDifferentInCertificate === "true")
      need(`${r}-proof`, attached(reg.proofOfNameChangeCertificate));

    ((reg.qualifications as Json[]) ?? []).forEach((q, qi) => {
      const d = `q${ri}${qi}`;
      need(`${d}-deg`, text(q.nameOfDegreeOrDiplomaObtained));
      need(`${d}-country`, text(q.country));
      need(`${d}-state`, text(q.state));
      need(`${d}-college`, text(q.college));
      need(`${d}-uni`, text(q.university));
      const year = text(q.yearOfAwardingDegreeDiploma);
      need(`${d}-year`, year);
      if (year && !(/^(19|20)\d{2}$/.test(year) && year <= today.slice(0, 4)))
        out[`${d}-year`] = "abdm_hpr_rule_year";
      need(`${d}-cert`, attached(q.degreeCertificate));
      need(`${d}-diff`, text(q.isNameDifferentInCertificate));
      if (q.isNameDifferentInCertificate === "true")
        need(`${d}-proof`, attached(q.proofOfNameChangeCertificate));
    });
  });

  need("w-cur", text(work.currentlyWorking));
  if (work.currentlyWorking === "0")
    need("w-reason", text(work.reasonForNotWorking));
  if (work.currentlyWorking === "1")
    need("w-status", text(work.chooseWorkStatus));
  if (needsWorkProof(work)) {
    need("w-cert", attached(work.certificateAttachment));
    if (!text(declaration.facilityId))
      out["w-facility"] = "abdm_hpr_rule_facility";
  }
  return out;
}

/** The form as ABDM gets it: answers that a later choice made irrelevant are left out. */
export function practitionerBody(form: Json): Json {
  const work = (form.currentWorkDetails as Json) ?? {};
  const working = work.currentlyWorking === "1";
  return {
    ...form,
    currentWorkDetails: {
      ...work,
      chooseWorkStatus: working ? work.chooseWorkStatus : "",
      purposeOfWork: working ? work.purposeOfWork : "",
      reasonForNotWorking: working ? "" : text(work.reasonForNotWorking),
      certificateAttachment: needsWorkProof(work)
        ? work.certificateAttachment
        : "",
      facilityDeclarationData: needsWorkProof(work)
        ? work.facilityDeclarationData
        : EMPTY_DECLARATION,
    },
  };
}
