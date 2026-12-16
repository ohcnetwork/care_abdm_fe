# care_abdm_fe

CARE 3.1 frontend plug for [care_abdm_be](https://gitlab.com/ohcnetwork/plugs/abdm/abdm-be): ABDM M1 (ABHA), M2 (HIP),
M3 (HIU) and M4 (HFR / HPR registry).

The screens are the ones in [ohcnetwork/care-abdm](https://github.com/ohcnetwork/care-abdm) `frontend/` (imported
verbatim at the commit in `.upstream-commit`, see the first commit). Their UI and UX are kept. Underneath, every call is
rewired from that project's `/api/abdm/…` backend to care_abdm_be's `/api/care_abdm_be/…`. Screens were added where
care_abdm_be does more than the upstream backend.

## How the rewiring works

- `src/lib/request.ts`: a route may carry `prepare` (rewrite the screen's call into the care_abdm_be call) and
  `transform` (map the answer back into the shape the screen reads). Errors in care_abdm_be's
  `{errors: [{type, code, msg, request_id}]}` are normalized into the refusal fields the screens show (`message`,
  `abdm_code`, `requestId`, `details`).
- `src/lib/facility.ts`: care_abdm_be scopes every desk call to a facility. The facility is read from the
  `/facility/<id>/` part of the URL, else from the `facilityId` the host passed to the last slot rendered
  (`manifest.tsx` wraps every slot).
- `src/lib/api/<area>.ts`: one route table per area (`identity` M1, `registry` M4, `hip` M2, `hiu` M3, `admin`, `dev`),
  merged in `src/lib/careApi.ts`, which also keeps the screen-facing types.
- ABHA journeys: care_abdm_be keeps ABDM's `txnId` and tokens server-side. The screens' `txnId` is the BE session id
  while a journey runs, and the `AbhaNumber` id once it has produced an account.

## What is where

| Area | Screens | care_abdm_be |
|---|---|---|
| M1 | ABHA wizard: create by Aadhaar OTP, **face** (ABHA app QR), **fingerprint / iris** (UIDAI RD device, `lib/rd-service.ts`), **demographic details**; log in by mobile / ABHA number / address / Aadhaar | `identity/abha/enrol/*`, `identity/abha/login/*` |
| M1 | Patient page ABHA panel: card; **refresh, QR, profile update, mobile change, Re-KYC, child ABHA, benefits, unlink** (⋯ menu) | `identity/abha_number/*`, `abha/child/`, `abha/benefit/` |
| M1 | Patient registration: prefill from ABHA; the new patient's page offers the ABHA to link in one click | `abha_number/<id>/link_patient/` |
| M1 | Patient search: Find by ABHA; **Scan & Share** (patient by today's token number, printable counter QR) | `abha/fetch_by_token/`, `abha/counter_qr/` |
| M2 | Encounter ABDM tab: care context, link now, **notify, SMS**, **link token, consents held by other facilities and their data transfers** | `hip/*` |
| M3 | Patient page records: consent requests, **refresh**, **re-fetch with narrower dates**, **transfer status**, **erasure**, FHIR viewer | `hiu/*` |
| M4 | Facility ABDM setup, HFR link / onboarding, Add facility wizard, user profile HPR (login, register, HPID, documents) | `registry/*` |
| Ops | Developer explorer (`/abdm/developer`, `?facility=` scoped) and admin dashboard (`/admin/abdm`) | `dev/*`, `admin/*`: care_abdm_be branch `abdm-dev-explorer`, `ABDM_DEVELOPER_MODE=true` |

## Linking an ABHA at registration

care_abdm_be links an ABHA with `abha_number/<id>/link_patient/`, which needs the patient's id, and CARE's create form
has none until it saves. The form writes `extensions.abdm.abha` (CARE drops extension namespaces nobody registered) and
remembers the ABHA for 30 minutes. The new patient's page then offers "Link this ABHA". If care_abdm_be registers a
patient extension named `abdm` that links on save, registration links without the extra click.

## Development

```bash
npm install
npm run dev        # vite build --watch + preview on :4174 (PORT to override)
npm run build
```

In care_fe's `.env`:

```bash
REACT_ENABLED_APPS=ohcnetwork/care_abdm_fe@localhost:4174/assets/remoteEntry.js
```

The "Add facility" override also needs `REACT_MFE_REGISTERED_COMPONENTS` to name `AddFacilitySheet`.

## Biometric enrolment

Fingerprint and iris capture talk to the device vendor's RD service on `127.0.0.1:11100–11120` (UIDAI RD protocol:
`RDSERVICE`, then `CAPTURE` with `PidOptions`, `env="P"`). The browser needs the RD service's CORS to allow the CARE
origin. The PID block goes to care_abdm_be unchanged.
