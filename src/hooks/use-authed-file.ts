import { getHeaders, withTimeout } from "@/lib/request";
import { useEffect, useState } from "react";

export type AuthedFile = { src: string; type: string };

async function errorOf(res: Response): Promise<Error> {
  const body = await res.json().catch(() => ({}));
  const first = Array.isArray(body.errors) ? body.errors[0] : undefined;
  return new Error(
    first?.msg ?? body.message ?? body.errors ?? `HTTP ${res.status}`,
  );
}

/** A file behind the CARE token (ABHA card, QR, HPR card) as an object URL, freed on unmount. */
export function useAuthedFile(path: string | null) {
  const [file, setFile] = useState<AuthedFile>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!path) return;
    let objectUrl: string | undefined;
    const ctrl = new AbortController();
    setFile(undefined);
    setError(undefined);
    fetch(new URL(path, window.CARE_API_URL), {
      headers: getHeaders(),
      signal: withTimeout(ctrl.signal),
    })
      .then(async (res) => {
        if (!res.ok) throw await errorOf(res);
        const blob = await res.blob();
        const type =
          (res.headers.get("Content-Type") || blob.type || "")
            .split(";")[0]
            .trim() || "image/png";
        objectUrl = URL.createObjectURL(blob);
        setFile({ src: objectUrl, type });
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setError(String(e.message ?? e));
      });
    return () => {
      ctrl.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  return { file, error };
}
