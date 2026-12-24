// Prints a label through Label Maker running on this PC.
const LABEL_MAKER = "http://127.0.0.1:17626";

export type LabelJob = {
  /** One label as a PNG, ideally 8 pixels per mm (50 × 80 mm = 400 × 640). */
  png: Blob;
  widthMm: number;
  heightMm: number;
  copies?: number;
};

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("The label picture couldn't be read."));
    reader.readAsDataURL(blob);
  });
}

/** Resolves once the label is sent; otherwise throws an Error to show the user. */
export async function printWithLabelMaker({ png, widthMm, heightMm, copies = 1 }: LabelJob): Promise<void> {
  const image = await toBase64(png);
  let response: Response;
  try {
    response = await fetch(`${LABEL_MAKER}/print`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, width: widthMm, height: heightMm, copies }),
    });
  } catch {
    throw new Error(
      "Label Maker isn't reachable. Open it on this PC, and if your browser asks about access to local devices or apps, choose Allow.",
    );
  }
  const result = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!response.ok || !result?.ok) throw new Error(result?.error ?? "Label Maker couldn't print the label.");
}
