import { useMaster } from "@/components/abdm/nhpr-shared";
import {
  type Attachment,
  SALUTATIONS,
  WORK_STATUS,
  needsWorkProof,
  specialityOf,
  specialitySystem,
} from "@/components/abdm/hpr-rules";
import { useTranslation } from "@/hooks/use-translation";
import { Fragment, type ReactNode } from "react";

type Json = Record<string, unknown>;

/** The names behind 1 or more registry codes (comma separated), from the list that offered them. */
function MasterName({
  kind,
  value,
  params = {},
}: {
  kind: string;
  value: unknown;
  params?: Record<string, string>;
}) {
  const codes = String(value ?? "")
    .split(",")
    .filter(Boolean);
  const rows = useMaster(kind, params, codes.length > 0);
  return (
    <>
      {codes
        .map(
          (code) =>
            rows.data?.results.find((row) => row.code === code)?.name ?? code,
        )
        .join(", ")}
    </>
  );
}

function Block({
  titleKey,
  rows,
}: {
  titleKey: string;
  /** Label key and value; a row without a value is left out. */
  rows: [string, ReactNode][];
}) {
  const { t } = useTranslation();
  const filled = rows.filter(([, value]) => value);
  if (!filled.length) return null;
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-semibold">{t(titleKey)}</h3>
      <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[14rem_1fr]">
        {filled.map(([key, value]) => (
          <Fragment key={key}>
            <dt className="text-muted-foreground">{t(key)}</dt>
            <dd className="mb-1 break-words sm:mb-0">{value}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}

/** Everything that will be sent, read only, before the person submits it (HPR-077). */
export default function HprPreview({
  form,
  systemParams,
}: {
  form: Json;
  /** Lists the degrees of 1 registration: the courses list takes the system of medicine by name. */
  systemParams: (registration: Json) => Record<string, string>;
}) {
  const { t } = useTranslation();
  const personal = form.personalInformation as Json;
  const comm = form.communicationAddress as Json;
  const contact = form.contactInformation as Json;
  const academic = form.registrationAcademic as Json;
  const work = form.currentWorkDetails as Json;
  const place = (work.facilityDeclarationData as Json) ?? {};
  const working = work.currentlyWorking === "1";
  const str = (value: unknown) => String(value ?? "");
  const file = (value: unknown) =>
    (typeof value === "string" ? value : (value as Attachment)?.data)
      ? t("abdm_hpr_file_attached")
      : "";
  const name = (
    kind: string,
    value: unknown,
    params?: Record<string, string>,
  ) => (value ? <MasterName kind={kind} value={value} params={params} /> : "");
  const yesNo = (value: unknown) =>
    value === "true" || value === "1" ? t("abdm_yes") : t("abdm_no");
  const status = (
    Object.keys(WORK_STATUS) as (keyof typeof WORK_STATUS)[]
  ).find((key) => WORK_STATUS[key] === work.chooseWorkStatus);

  return (
    <div className="grid gap-5">
      <Block
        titleKey="abdm_hpr_block_personal"
        rows={[
          [
            "abdm_hpr_full_name",
            [
              SALUTATIONS.find((s) => s.code === personal.salutation)?.name,
              personal.firstName,
              personal.middleName,
              personal.lastName,
            ]
              .filter(Boolean)
              .join(" "),
          ],
          ["abdm_hpr_dob", str(personal.dateOfBirth)],
          [
            "abdm_hpr_gender",
            personal.gender
              ? t(`abdm_gender_${str(personal.gender).toLowerCase()}`)
              : "",
          ],
          [
            "abdm_hpr_nationality",
            <MasterName kind="countries" value={personal.nationality} />,
          ],
          [
            "abdm_hpr_languages",
            <MasterName kind="languages" value={personal.languagesSpoken} />,
          ],
          [
            "abdm_hpr_place_of_birth_state",
            name("hpr-states", personal.placeOfBirthState),
          ],
          [
            "abdm_hfr_district",
            name("hpr-districts", personal.district, {
              state: str(personal.placeOfBirthState),
            }),
          ],
          [
            "abdm_hfr_subdistrict",
            name("hpr-subdistricts", personal.subDistrict, {
              district: str(personal.district),
            }),
          ],
          ["abdm_hpr_city", str(personal.city)],
          ["abdm_hpr_category", str(personal.category)],
          ["abdm_hpr_father", str(personal.fatherName)],
          ["abdm_hpr_mother", str(personal.motherName)],
          ["abdm_hpr_spouse", str(personal.spouseName)],
          ["abdm_hpr_official_mobile", str(form.officialMobile)],
          ["abdm_hpr_official_email", str(form.officialEmail)],
          ["abdm_hpr_visible_public", yesNo(form.profileVisibleToPublic)],
          ["abdm_hpr_visible_photo", yesNo(form.visibleProfilePicture)],
          ["abdm_hpr_profile_photo", file(form.profilePhoto)],
        ]}
      />
      <Block
        titleKey="abdm_hpr_block_address"
        rows={[
          ["abdm_hpr_address_kyc", str(form.addressAsPerKYC)],
          ["abdm_hpr_same_as_kyc", yesNo(comm.isCommunicationAddressAsPerKYC)],
          ...(comm.isCommunicationAddressAsPerKYC === "false"
            ? ([
                ["abdm_hpr_address_name", str(comm.name)],
                ["abdm_hfr_address", str(comm.address)],
                ["abdm_hpr_city", str(comm.city)],
                [
                  "abdm_hfr_subdistrict",
                  name("hpr-subdistricts", comm.subDistrict, {
                    district: str(comm.district),
                  }),
                ],
                [
                  "abdm_hfr_district",
                  name("hpr-districts", comm.district, {
                    state: str(comm.state),
                  }),
                ],
                ["abdm_hfr_state", name("hpr-states", comm.state)],
                ["abdm_hpr_country", name("countries", comm.country)],
                ["abdm_hfr_pincode", str(comm.pincode)],
              ] as [string, ReactNode][])
            : []),
        ]}
      />
      <Block
        titleKey="abdm_hpr_block_contact"
        rows={[
          ["abdm_hpr_public_mobile", str(contact.publicMobileNumber)],
          ["abdm_hfr_landline", str(contact.landLineNumber)],
          ["abdm_hpr_public_email", str(contact.publicEmail)],
        ]}
      />
      {(academic.registrationData as Json[]).map((reg, ri) => (
        <div key={ri} className="grid gap-4 rounded-md border p-3">
          <Block
            titleKey="abdm_hpr_block_registration"
            rows={[
              [
                "abdm_hpid_category",
                <MasterName kind="hpr-categories" value={academic.category} />,
              ],
              [
                "abdm_hpr_system_of_medicine",
                <MasterName
                  kind="hpr-subcategories"
                  params={{ category: str(academic.category) }}
                  value={reg.categoryId}
                />,
              ],
              [
                "abdm_hpr_speciality",
                ri === 0
                  ? name("hpr-specialities", specialityOf(form), {
                      som: specialitySystem(systemParams(reg).system),
                    })
                  : "",
              ],
              [
                "abdm_hpr_council",
                <MasterName
                  kind={
                    form.healthProfessionalType === "nurse"
                      ? "nurse-councils"
                      : "medical-councils"
                  }
                  value={reg.registeredWithCouncil}
                />,
              ],
              ["abdm_hpr_registration_number", str(reg.registrationNumber)],
              ["abdm_hpr_registration_date", str(reg.registrationDate)],
              [
                "abdm_hpr_permanent",
                reg.isPermanentOrRenewable === "Renewable"
                  ? `${t("abdm_hpr_renewable")}, ${str(reg.renewableDueDate)}`
                  : t("abdm_hpr_permanent_yes"),
              ],
              [
                "abdm_hpr_registration_certificate",
                file(reg.registrationCertificate),
              ],
              [
                "abdm_hpr_name_differs",
                yesNo(reg.isNameDifferentInCertificate),
              ],
              [
                "abdm_hpr_name_change_proof",
                reg.isNameDifferentInCertificate === "true"
                  ? file(reg.proofOfNameChangeCertificate)
                  : "",
              ],
            ]}
          />
          {(reg.qualifications as Json[]).map((q, qi) => (
            <Block
              key={qi}
              titleKey="abdm_hpr_block_qualification"
              rows={[
                [
                  "abdm_hpr_degree",
                  <MasterName
                    kind="courses"
                    params={systemParams(reg)}
                    value={q.nameOfDegreeOrDiplomaObtained}
                  />,
                ],
                [
                  "abdm_hpr_country",
                  <MasterName kind="countries" value={q.country} />,
                ],
                [
                  "abdm_hfr_state",
                  <MasterName kind="hpr-states" value={q.state} />,
                ],
                [
                  "abdm_hpr_college",
                  <MasterName
                    kind="colleges-by-state"
                    params={{ state: str(q.state) }}
                    value={q.college}
                  />,
                ],
                [
                  "abdm_hpr_university",
                  <MasterName
                    kind="universities"
                    params={{ college: str(q.college) }}
                    value={q.university}
                  />,
                ],
                [
                  "abdm_hpr_year",
                  [
                    q.monthOfAwardingDegreeDiploma,
                    q.yearOfAwardingDegreeDiploma,
                  ]
                    .filter(Boolean)
                    .join(" "),
                ],
                ["abdm_hpr_degree_certificate", file(q.degreeCertificate)],
                [
                  "abdm_hpr_name_differs",
                  yesNo(q.isNameDifferentInCertificate),
                ],
                [
                  "abdm_hpr_name_change_proof",
                  q.isNameDifferentInCertificate === "true"
                    ? file(q.proofOfNameChangeCertificate)
                    : "",
                ],
              ]}
            />
          ))}
        </div>
      ))}
      <Block
        titleKey="abdm_hpr_block_work"
        rows={[
          ["abdm_hpr_currently_working", yesNo(work.currentlyWorking)],
          [
            "abdm_hpr_reason_not_working",
            working ? "" : str(work.reasonForNotWorking),
          ],
          [
            "abdm_hpr_work_status",
            working && status ? t(`abdm_hpr_work_${status}`) : "",
          ],
          ["abdm_hpr_purpose_of_work", working ? str(work.purposeOfWork) : ""],
          [
            "abdm_hpr_proof_of_work",
            needsWorkProof(work) ? file(work.certificateAttachment) : "",
          ],
          [
            "abdm_hpr_workplace",
            needsWorkProof(work) && place.facilityId
              ? `${str(place.facilityName)} (${str(place.facilityId)})`
              : "",
          ],
          [
            "abdm_hpr_department",
            needsWorkProof(work) ? str(place.facilityDepartment) : "",
          ],
          [
            "abdm_hpr_designation",
            needsWorkProof(work) ? str(place.facilityDesignation) : "",
          ],
          [
            "abdm_hpr_ministry",
            needsWorkProof(work)
              ? name("psu", (place.ministry as Json)?.ministry)
              : "",
          ],
        ]}
      />
    </div>
  );
}
