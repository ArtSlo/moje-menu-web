// Kody kreskowe i QR. Biblioteka ZXing jest duża, więc wczytujemy ją dopiero przy pierwszym użyciu.
import { html, useEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { normalizeBarcode } from '../domain/shopping.js';
import { Button, Dialog, TextField, openDialog } from './kit.js';

let library;
export const loadZXing = () => (library ??= new Promise((resolve, reject) => {
  const script = Object.assign(document.createElement('script'), { src: 'vendor/zxing.js', onload: () => resolve(window.ZXing), onerror: reject });
  document.head.append(script);
}).catch((error) => {
  library = null;
  throw error;
}));

/** Zwraca funkcję (canvas) -> tekst kodu albo null. */
export function createDecoder(ZXing, qr) {
  const { BarcodeFormat, DecodeHintType } = ZXing;
  const reader = new ZXing.MultiFormatReader();
  // UPC-A jest odczytywany jako EAN-13 z zerem na początku, więc jeden produkt ma zawsze jeden zapis
  const formats = qr ? [BarcodeFormat.QR_CODE] : [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8];
  reader.setHints(new Map([[DecodeHintType.POSSIBLE_FORMATS, formats], [DecodeHintType.TRY_HARDER, true]]));
  const read = (gray, width, height) => {
    try {
      const source = new ZXing.RGBLuminanceSource(gray, width, height);
      return reader.decodeWithState(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source))).getText();
    } catch {
      return null; // na tym obrazie nie ma kodu
    } finally {
      reader.reset();
    }
  };
  return (canvas) => {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height);
    const gray = new Uint8ClampedArray(width * height);
    for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
    const found = read(gray, width, height);
    if (found || qr) return found;
    // Kod kreskowy może leżeć pionowo
    const rotated = new Uint8ClampedArray(gray.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rotated[x * height + height - 1 - y] = gray[y * width + x];
    return read(rotated, height, width);
  };
}

const CAMERA_ERRORS = {
  NotAllowedError: 'Aby skanować, zezwól na użycie aparatu w ustawieniach przeglądarki. Obraz nie opuszcza telefonu.',
  NotFoundError: 'Nie znaleziono aparatu.',
};

function Scanner({ qr, close }) {
  const video = useRef();
  const [error, setError] = useState(null);
  const [torch, setTorch] = useState(null);
  const [typed, setTyped] = useState('');

  useEffect(() => {
    let stream;
    let active = true;
    let timer;
    (async () => {
      const ZXing = await loadZXing();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!active) return stream.getTracks().forEach((track) => track.stop());
      const [track] = stream.getVideoTracks();
      if (track.getCapabilities?.().torch) setTorch({ track, on: false });
      video.current.srcObject = stream;
      await video.current.play();
      const decode = createDecoder(ZXing, qr);
      const canvas = document.createElement('canvas');
      const scan = () => {
        if (!active) return;
        const { videoWidth: width, videoHeight: height } = video.current;
        if (width) {
          const scale = Math.min(1, 1000 / Math.max(width, height));
          canvas.width = Math.round(width * scale);
          canvas.height = Math.round(height * scale);
          canvas.getContext('2d', { willReadFrequently: true }).drawImage(video.current, 0, 0, canvas.width, canvas.height);
          const text = decode(canvas);
          if (text) return close(text);
        }
        timer = setTimeout(scan, 120);
      };
      scan();
    })().catch((reason) => {
      console.error(reason);
      if (active) setError(CAMERA_ERRORS[reason.name] ?? 'Nie udało się włączyć aparatu.');
    });
    return () => {
      active = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const code = normalizeBarcode(typed);
  return html`
    <${Dialog} title=${qr ? 'Odbierz listę kodem QR' : 'Skanuj kod'} close=${close} cancel="Zamknij"
      confirm=${!qr && { label: 'Dalej', disabled: !code, run: () => close(code) }}>
      ${error ? html`<p class="error">${error}</p>` : html`
        <video ref=${video} class="scanner" playsinline muted></video>
        <p>${qr ? 'Skieruj aparat na kod QR z listy w aplikacji Moje Menu' : 'Skieruj aparat na kod kreskowy'}</p>`}
      ${torch && html`<${Button} icon="light" onClick=${async () => {
        await torch.track.applyConstraints({ advanced: [{ torch: !torch.on }] });
        setTorch({ ...torch, on: !torch.on });
      }}>Latarka<//>`}
      ${!qr && html`<${TextField} label="Albo wpisz cyfry kodu" inputmode="numeric" value=${typed} onChange=${setTyped} />`}
    <//>`;
}
export const scanBarcode = () => openDialog((close) => html`<${Scanner} close=${close} />`);
export const scanQr = () => openDialog((close) => html`<${Scanner} qr close=${close} />`);

/** Kod QR jako ścieżka SVG: jeden punkt na moduł, z wymaganym białym marginesem. */
export async function qrPath(text) {
  const ZXing = await loadZXing();
  const matrix = new ZXing.QRCodeWriter().encode(text, ZXing.BarcodeFormat.QR_CODE, 0, 0, new Map([[ZXing.EncodeHintType.MARGIN, 4]]));
  let path = '';
  for (let y = 0; y < matrix.getHeight(); y++) {
    for (let x = 0; x < matrix.getWidth(); x++) if (matrix.get(x, y)) path += `M${x} ${y}h1v1h-1z`;
  }
  return { size: matrix.getWidth(), path };
}
export async function showQr(title, text) {
  const { size, path } = await qrPath(text);
  return openDialog((close) => html`
    <${Dialog} title=${title} close=${close} cancel="Zamknij">
      <svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="Kod QR" shape-rendering="crispEdges"><path d=${path} /></svg>
      <p>Na drugim telefonie: Zakupy → ikona skanera. Kod zawiera tylko to, co zostało do kupienia.</p>
    <//>`);
}
