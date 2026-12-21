/**
 * UIDAI RD service (Registered Device) capture, for fingerprint and iris enrolment.
 *
 * The device vendor's RD service listens on 127.0.0.1, one of ports 11100-11120, and speaks the
 * UIDAI RD protocol: `RDSERVICE` on `/` describes it (status READY/NOTREADY and its CAPTURE
 * path), `CAPTURE` with `<PidOptions>` returns the encrypted `<PidData>` XML. care_abdm_be
 * forwards that PID block to ABHA as-is; the browser never sees the biometric itself.
 */
export type Modality = "fingerprint" | "iris";

export class RdServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RdServiceError";
  }
}

const PORTS = Array.from({ length: 21 }, (_, i) => 11100 + i);

type Device = { base: string; capturePath: string; info: string };

let cached: Device | null = null;

async function probe(port: number): Promise<Device | null> {
  const base = `http://127.0.0.1:${port}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const res = await fetch(`${base}/`, {
      method: "RDSERVICE",
      signal: ctrl.signal,
    });
    const xml = await res.text();
    if (!/status="READY"/i.test(xml)) return null;
    const capturePath =
      xml.match(/<Interface[^>]*id="CAPTURE"[^>]*path="([^"]+)"/i)?.[1] ??
      "/rd/capture";
    const info = xml.match(/info="([^"]*)"/i)?.[1] ?? "";
    return { base, capturePath, info };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function findDevice(): Promise<Device> {
  if (cached && (await probe(Number(new URL(cached.base).port)))) return cached;
  // All ports at once: one after another took up to 30 s when no device was attached.
  const found = await Promise.all(PORTS.map(probe));
  const device = found.find(Boolean);
  if (device) return (cached = device);
  throw new RdServiceError(
    "No ready RD device found. Connect the fingerprint or iris device and start its RD service.",
  );
}

function pidOptions(modality: Modality, env: string) {
  const counts =
    modality === "fingerprint"
      ? 'fCount="1" fType="2" iCount="0" iType="0"'
      : 'fCount="0" fType="0" iCount="1" iType="0"';
  return `<?xml version="1.0"?><PidOptions ver="1.0"><Opts ${counts} pCount="0" pType="0" format="0" pidVer="2.0" timeout="15000" posh="UNKNOWN" env="${env}" /></PidOptions>`;
}

/** Captures one fingerprint or iris and returns the `<PidData>` XML. */
export async function capturePid(
  modality: Modality,
  { env = "P" }: { env?: string } = {},
): Promise<string> {
  const device = await findDevice();
  let xml: string;
  try {
    const res = await fetch(`${device.base}${device.capturePath}`, {
      method: "CAPTURE",
      headers: { "Content-Type": "text/xml", Accept: "text/xml" },
      body: pidOptions(modality, env),
      // The device itself gives up after the PidOptions timeout (15 s).
      signal: AbortSignal.timeout(30_000),
    });
    xml = await res.text();
  } catch {
    throw new RdServiceError("The RD service stopped answering. Try again.");
  }
  const err = xml.match(/errCode="(\d+)"/)?.[1];
  if (err && err !== "0") {
    const info = xml.match(/errInfo="([^"]*)"/)?.[1] ?? `error ${err}`;
    throw new RdServiceError(`Capture failed: ${info}`);
  }
  if (!/<PidData/i.test(xml)) {
    throw new RdServiceError("The RD service returned no PID data.");
  }
  return xml;
}
