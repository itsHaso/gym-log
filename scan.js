// Barcode scanning + food lookup. Both need internet; nothing here needs our own server.

// iPhone Safari has no built-in barcode reader, so we load one (ZXing compiled to
// WebAssembly) from a CDN, only when you actually scan. Pinned version = no surprise updates.
const PONYFILL = 'https://fastly.jsdelivr.net/npm/barcode-detector@3.2.6/dist/es/ponyfill.min.js';
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']; // the codes on food packaging

async function getDetector() {
  // Android Chrome has one built in: use it when it can read food barcodes.
  if ('BarcodeDetector' in window) {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    if (formats.length) return new window.BarcodeDetector({ formats });
  }
  const { BarcodeDetector } = await import(PONYFILL);
  return new BarcodeDetector({ formats: FORMATS });
}

// Shows the back camera in `video` and resolves with the first barcode it reads,
// or null if `signal` is aborted (you tapped Cancel). Always turns the camera off.
export async function scanBarcode(video, signal) {
  const [detector, stream] = await Promise.all([
    getDetector(),
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }),
  ]);
  try {
    if (signal.aborted) return null;
    video.srcObject = stream;
    await video.play();
    while (!signal.aborted) {
      const codes = await detector.detect(video).catch(() => []);
      if (codes.length) return codes[0].rawValue;
      await new Promise((r) => setTimeout(r, 200)); // ~5 tries a second is plenty
    }
    return null;
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  }
}

// Looks the barcode up in Open Food Facts, a free, open food database.
// Returns null when the product isn't in it.
export async function lookupProduct(code) {
  const fields = 'product_name,brands,nutriments,serving_quantity,serving_size';
  const res = await fetch(
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${fields}`,
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Food lookup failed (${res.status})`);
  const data = await res.json();
  if (data.status !== 1 || !data.product) return null;

  const p = data.product;
  const n = p.nutriments ?? {};
  // Some products only list energy in kJ. 1 kcal = 4.184 kJ.
  const kcal100 = n['energy-kcal_100g'] ?? (n.energy_100g != null ? n.energy_100g / 4.184 : null);
  const brand = p.brands?.split(',')[0]?.trim();
  return {
    code,
    name: [brand, p.product_name].filter(Boolean).join(' ') || `Barcode ${code}`,
    kcal100,
    protein100: n.proteins_100g ?? null,
    servingG: Number(p.serving_quantity) || null,
    servingLabel: p.serving_size || '',
  };
}
