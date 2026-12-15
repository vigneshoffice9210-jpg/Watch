// Bulk export and import of products as CSV (opens in Excel / Google Sheets).
import { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, FileUp, PlusCircle, RefreshCw, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { downloadText, parseCSV, toCSV } from '../../lib/csv';
import { Button, ErrorNote, cx } from '../../components/ui';

export const COLUMNS = ['slug', 'name', 'brand', 'type', 'gender', 'price', 'mrp', 'stock', 'status', 'description', 'specs', 'tags', 'image', 'try_on_image', 'gallery', 'featured', 'new', 'vault', 'visible'];

// Header spellings people commonly use in spreadsheets -> our column names.
const ALIASES = {
  title: 'name', 'product name': 'name', product: 'name', 'url': 'slug', 'product url': 'slug', handle: 'slug',
  category: 'type', for: 'gender', 'selling price': 'price', 'sale price': 'price', 'price (₹)': 'price',
  'mrp (₹)': 'mrp', 'compare at price': 'mrp', quantity: 'stock', qty: 'stock', inventory: 'stock',
  'stock status': 'status', 'image url': 'image', 'main image': 'image', 'try-on image': 'try_on_image', 'try on image': 'try_on_image',
  images: 'gallery', 'gallery images': 'gallery', 'new arrival': 'new', 'is new': 'new', 'is featured': 'featured',
  active: 'visible', 'visible in store': 'visible', published: 'visible',
};
const normalise = (h) => {
  const k = String(h).trim().toLowerCase();
  if (COLUMNS.includes(k)) return k;
  if (ALIASES[k]) return ALIASES[k];
  const u = k.replace(/[\s-]+/g, '_');
  return COLUMNS.includes(u) ? u : null;
};

const HELP = [
  ['name, brand, price', 'Required for new products.'],
  ['slug', 'Leave empty for new products. Used to find existing products to update.'],
  ['type', 'classic, sport, statement, dress or smart'],
  ['gender', 'men, women or unisex'],
  ['status', 'auto (from stock) or preorder'],
  ['specs', 'Case size: 40 mm | Strap: Leather'],
  ['tags', 'formal, gift, black'],
  ['gallery', 'Extra image links separated by |'],
  ['featured, new, vault, visible', 'yes or no'],
];

const stamp = () => new Date().toISOString().slice(0, 10);

export async function exportProducts() {
  const { rows } = await api('/products/export');
  downloadText(`products-${stamp()}.csv`, toCSV(COLUMNS, rows));
  return rows.length;
}

export function downloadTemplate() {
  const example = {
    slug: '', name: 'Meridian Classic Ivory Dial', brand: 'Kairos', type: 'classic', gender: 'men', price: 2499, mrp: 3499, stock: 10, status: 'auto',
    description: 'A warm gold case framing an ivory dial on a brown leather strap.', specs: 'Case size: 40 mm | Strap: Leather | Water resistance: 30 m',
    tags: 'formal, gift, brown', image: '/watches/kairos-meridian-classic.svg', try_on_image: '', gallery: '', featured: 'no', new: 'yes', vault: 'no', visible: 'yes',
  };
  downloadText('products-template.csv', toCSV(COLUMNS, [example]));
}

export function ImportDialog({ onClose, onDone }) {
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState(null);
  const [ignored, setIgnored] = useState([]);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [drag, setDrag] = useState(false);
  const [show, setShow] = useState('all');

  const reset = () => { setFile(null); setRows(null); setPreview(null); setResult(null); setErr(null); setIgnored([]); };

  const read = async (f) => {
    reset();
    if (!f) return;
    if (!/\.(csv|txt)$/i.test(f.name)) { setErr(new Error('Please choose a .csv file. In Excel use File → Save As → CSV UTF-8.')); return; }
    setFile(f);
    setBusy(true);
    try {
      const table = parseCSV(await f.text());
      if (table.length < 2) throw new Error('The file needs a header row and at least one product row.');
      const headers = table[0].map(normalise);
      if (!headers.includes('name') && !headers.includes('slug')) throw new Error('Could not find a "name" or "slug" column. Download the template to see the expected columns.');
      setIgnored(table[0].filter((_, i) => !headers[i]).map((h) => h.trim()).filter(Boolean));
      const objs = table.slice(1).map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? '']).filter(([h]) => h)));
      setRows(objs);
      setPreview(await api('/products/import', { method: 'POST', body: { rows: objs, dryRun: true } }));
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  const commit = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api('/products/import', { method: 'POST', body: { rows, dryRun: false } });
      setResult(r);
      onDone(r.summary);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  const s = preview?.summary;
  const ok = s ? s.create + s.update : 0;
  const list = preview?.results.filter((r) => show === 'all' || r.action === show) || [];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-navy/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="relative mx-auto my-8 max-w-3xl rounded-xl border border-border bg-card shadow-2xl">
        <header className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="flex items-center gap-2 font-serif text-xl font-bold"><FileUp className="h-5 w-5 text-primary" /> Import products</h2>
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-accent" aria-label="Close"><X className="h-5 w-5" /></button>
        </header>

        <div className="space-y-5 p-6">
          {result ? (
            <div className="space-y-4 py-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
              <p className="font-serif text-xl font-bold">Import complete</p>
              <p className="text-sm text-muted-foreground">
                {result.summary.create} added · {result.summary.update} updated{result.summary.error ? ` · ${result.summary.error} skipped because of errors` : ''}
              </p>
              <div className="flex justify-center gap-2">
                <Button variant="navy" onClick={onClose}>Done</Button>
                <Button variant="outline" onClick={reset}>Import another file</Button>
              </div>
            </div>
          ) : (
            <>
              {!preview && (
                <>
                  <ol className="grid gap-3 text-sm sm:grid-cols-3">
                    {['Download the template, or export your products to edit them.', 'Fill it in with Excel or Google Sheets and save as CSV.', 'Upload it here, check the preview, then import.'].map((t, i) => (
                      <li key={i} className="flex gap-2.5 rounded-lg bg-muted p-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-gold">{i + 1}</span>{t}</li>
                    ))}
                  </ol>
                  <button type="button" onClick={() => input.current?.click()}
                    onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                    onDrop={(e) => { e.preventDefault(); setDrag(false); read(e.dataTransfer.files[0]); }}
                    className={cx('flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors', drag ? 'border-primary bg-accent' : 'border-border hover:border-primary/50 hover:bg-muted/60')}>
                    <Upload className="h-8 w-8 text-primary" />
                    <span className="text-sm font-semibold">{busy ? 'Reading file…' : 'Drop your CSV file here, or click to choose'}</span>
                    <span className="text-xs text-muted-foreground">Up to 2,000 products per file</span>
                  </button>
                  <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { read(e.target.files[0]); e.target.value = ''; }} />
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="button" size="sm" variant="outline" onClick={downloadTemplate}><FileSpreadsheet /> Download template</Button>
                    <span className="text-xs text-muted-foreground">Existing products are matched by <b>slug</b> (or brand + name) and updated. Blank cells keep the current value.</span>
                  </div>
                  <details className="rounded-lg border border-border text-sm">
                    <summary className="cursor-pointer px-4 py-2.5 font-medium">Column guide</summary>
                    <dl className="grid gap-x-4 gap-y-2 border-t border-border px-4 py-3 sm:grid-cols-[180px_1fr]">
                      {HELP.map(([k, v]) => <div key={k} className="contents"><dt className="font-mono text-xs font-semibold">{k}</dt><dd className="text-xs text-muted-foreground">{v}</dd></div>)}
                    </dl>
                  </details>
                </>
              )}

              <ErrorNote error={err} />

              {preview && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted px-4 py-3 text-sm">
                    <span className="flex items-center gap-2 font-medium"><FileSpreadsheet className="h-4 w-4 text-primary" /> {file?.name} · {preview.results.length} row(s)</span>
                    <button onClick={reset} className="text-xs font-semibold text-primary hover:underline">Choose a different file</button>
                  </div>
                  {ignored.length > 0 && <p className="text-xs text-muted-foreground">Ignored columns: {ignored.join(', ')}</p>}
                  <div className="grid grid-cols-3 gap-3">
                    {[['create', 'New', PlusCircle, 'text-success'], ['update', 'Updates', RefreshCw, 'text-primary'], ['error', 'Errors', AlertCircle, 'text-destructive']].map(([k, label, Icon, cls]) => (
                      <button key={k} onClick={() => setShow(show === k ? 'all' : k)} className={cx('rounded-lg border p-3 text-left transition-colors', show === k ? 'border-primary bg-accent/60' : 'border-border hover:bg-muted/60')}>
                        <span className={cx('flex items-center gap-1.5 text-xs font-medium', cls)}><Icon className="h-3.5 w-3.5" /> {label}</span>
                        <span className="mt-1 block font-serif text-2xl font-bold">{s[k]}</span>
                      </button>
                    ))}
                  </div>
                  <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                        <tr><th className="px-3 py-2 font-medium">Row</th><th className="px-3 py-2 font-medium">Product</th><th className="px-3 py-2 font-medium">Result</th></tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {list.map((r) => (
                          <tr key={r.row} className={r.action === 'error' ? 'bg-destructive/[0.04]' : ''}>
                            <td className="px-3 py-2 text-xs text-muted-foreground">{r.row}</td>
                            <td className="px-3 py-2"><span className="block font-medium">{r.name || '—'}</span><span className="text-xs text-muted-foreground">{r.brand}{r.slug && ` · ${r.slug}`}</span></td>
                            <td className="px-3 py-2 text-xs">
                              {r.action === 'create' && <span className="font-semibold text-success">Will be added</span>}
                              {r.action === 'update' && <span className="font-semibold text-primary">Will be updated</span>}
                              {r.action === 'error' && <span className="text-destructive"><b>Skipped:</b> {r.errors.join('; ')}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
                    {s.error > 0 && <p className="min-w-52 flex-1 text-xs text-muted-foreground">Rows with errors are skipped. Fix them in the file and import again any time.</p>}
                    <Button variant="ghost" onClick={onClose}>Cancel</Button>
                    <Button onClick={commit} disabled={busy || !ok}>{busy ? 'Importing…' : `Import ${ok} product${ok === 1 ? '' : 's'}`}</Button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

