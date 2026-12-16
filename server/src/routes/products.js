import express, { Router } from 'express';
import { pool, q, one, mapProduct, deriveStockStatus } from '../db.js';
import { requireAdmin, optionalAuth } from '../middleware/auth.js';
import { adminUpload, fileUrl } from '../upload.js';
import { formLimiter, submitLimiter, verifyUploads } from '../security.js';

const r = Router();

const SORTS = {
  featured: 'is_featured DESC, created_at DESC',
  newest: 'created_at DESC',
  'price-asc': 'price ASC',
  'price-desc': 'price DESC',
  name: 'name ASC',
};

/**
 * GET /api/products
 * Filters: q, brand, type, gender, minPrice, maxPrice, availability (in_stock|preorder|any),
 *          featured, isNew, vault, tryOn, ids (comma list), sort, limit, includeInactive (admin)
 */
r.get('/', optionalAuth, async (req, res, next) => {
  try {
    const f = req.query;
    const where = [];
    const params = [];
    if (!(f.includeInactive && req.user?.role === 'admin')) where.push('is_active = 1');
    if (f.q) {
      where.push('(name LIKE ? OR brand LIKE ? OR description LIKE ?)');
      params.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`);
    }
    if (f.brand) { where.push('brand = ?'); params.push(f.brand); }
    if (f.type) { where.push('type = ?'); params.push(f.type); }
    if (f.gender) { where.push("(gender = ? OR gender = 'unisex')"); params.push(f.gender); }
    if (f.minPrice) { where.push('price >= ?'); params.push(Number(f.minPrice)); }
    if (f.maxPrice) { where.push('price < ?'); params.push(Number(f.maxPrice)); }
    if (f.availability === 'in_stock') where.push("stock_status IN ('in_stock','low_stock')");
    if (f.availability === 'preorder') where.push("stock_status = 'preorder'");
    if (f.featured === '1') where.push('is_featured = 1');
    if (f.isNew === '1') where.push('is_new = 1');
    if (f.vault === '1') where.push('is_vault = 1');
    if (f.tryOn === '1') where.push('try_on_image IS NOT NULL');
    if (f.ids) {
      const ids = String(f.ids).split(',').map(Number).filter(Boolean);
      if (!ids.length) return res.json({ products: [] });
      where.push(`id IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
    }
    const order = SORTS[f.sort] || SORTS.featured;
    const limit = Math.min(Number(f.limit) || 200, 500);
    const rows = await q(
      `SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`,
      [...params, limit],
    );
    res.json({ products: rows.map(mapProduct) });
  } catch (e) { next(e); }
});

/** GET /api/products/meta — brands, types and price range for filter UIs. */
r.get('/meta', async (_req, res, next) => {
  try {
    const brands = await q('SELECT brand, COUNT(*) AS count FROM products WHERE is_active = 1 GROUP BY brand ORDER BY brand');
    const types = await q('SELECT type, COUNT(*) AS count FROM products WHERE is_active = 1 GROUP BY type ORDER BY type');
    res.json({ brands, types });
  } catch (e) { next(e); }
});

/* ---------------- Bulk export / import (admin) ---------------- */

const TYPES = ['classic', 'sport', 'statement', 'dress', 'smart'];
const GENDERS = { men: 'men', man: 'men', male: 'men', women: 'women', woman: 'women', female: 'women', unisex: 'unisex', everyone: 'unisex', all: 'unisex' };
const yesNo = (b) => (b ? 'yes' : 'no');

/** "Case size: 40 mm | Strap: Leather" <-> { "Case size": "40 mm", Strap: "Leather" } */
const specsToText = (o) => Object.entries(o || {}).map(([k, v]) => `${k}: ${v}`).join(' | ');
function specsFromText(s) {
  const t = String(s).trim();
  if (t.startsWith('{')) { try { return JSON.parse(t); } catch { return null; } }
  const out = {};
  for (const part of t.split('|')) {
    const i = part.indexOf(':');
    if (i < 1) { if (part.trim()) return null; continue; }
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** GET /api/products/export — every product (hidden ones too) as flat rows for CSV. */
r.get('/export', requireAdmin, async (_req, res, next) => {
  try {
    const rows = (await q('SELECT * FROM products ORDER BY brand, name')).map(mapProduct);
    res.json({
      rows: rows.map((p) => ({
        slug: p.slug, name: p.name, brand: p.brand, type: p.type, gender: p.gender,
        price: p.price, mrp: p.mrp ?? '', stock: p.stock, status: p.stockStatus === 'preorder' ? 'preorder' : 'auto',
        description: p.description || '', specs: specsToText(p.specs), tags: (p.tags || []).join(', '),
        image: p.image || '', try_on_image: p.tryOnImage || '', gallery: (p.images || []).filter((s) => s !== p.image).join(' | '),
        featured: yesNo(p.isFeatured), new: yesNo(p.isNew), vault: yesNo(p.isVault), visible: yesNo(p.isActive),
      })),
    });
  } catch (e) { next(e); }
});

/**
 * Turns one CSV row into the body shape productFromBody() understands.
 * Blank cells become undefined, which means "keep the current value" for an existing product.
 */
function rowToBody(row) {
  const v = (k) => { const x = row[k]; return x === undefined || x === null || String(x).trim() === '' ? undefined : String(x).trim(); };
  const errors = [];
  const bool = (k) => {
    const x = v(k);
    if (x === undefined) return undefined;
    const t = x.toLowerCase();
    if (['yes', 'y', 'true', '1'].includes(t)) return true;
    if (['no', 'n', 'false', '0'].includes(t)) return false;
    errors.push(`"${k}" must be yes or no`);
    return undefined;
  };
  const money = (k) => {
    const x = v(k);
    if (x === undefined) return undefined;
    const n = Number(x.replace(/[₹,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0) { errors.push(`"${k}" must be a number`); return undefined; }
    return n;
  };
  const body = { name: v('name'), brand: v('brand'), slug: v('slug'), description: v('description') };
  body.price = money('price');
  body.mrp = money('mrp');
  const stock = v('stock');
  if (stock !== undefined) {
    if (!/^\d+$/.test(stock)) errors.push('"stock" must be a whole number'); else body.stock = Number(stock);
  }
  const type = v('type');
  if (type !== undefined) { if (TYPES.includes(type.toLowerCase())) body.type = type.toLowerCase(); else errors.push(`"type" must be one of ${TYPES.join(', ')}`); }
  const gender = v('gender');
  if (gender !== undefined) { if (GENDERS[gender.toLowerCase()]) body.gender = GENDERS[gender.toLowerCase()]; else errors.push('"gender" must be men, women or unisex'); }
  const status = v('status');
  if (status !== undefined) {
    const t = status.toLowerCase().replace(/[\s_-]/g, '');
    if (t === 'preorder') body.stockStatus = 'preorder'; else if (['auto', 'instock', ''].includes(t)) body.stockStatus = 'auto'; else errors.push('"status" must be auto or preorder');
  }
  const specs = v('specs');
  if (specs !== undefined) { const o = specsFromText(specs); if (o) body.specs = JSON.stringify(o); else errors.push('"specs" should look like "Case size: 40 mm | Strap: Leather"'); }
  const tags = v('tags');
  if (tags !== undefined) body.tags = JSON.stringify(tags.split(/[,|]/).map((t) => t.trim().toLowerCase()).filter(Boolean));
  if (v('image') !== undefined) body.imageUrl = v('image');
  if (v('try_on_image') !== undefined) body.tryOnImageUrl = v('try_on_image');
  const gallery = v('gallery');
  if (gallery !== undefined) body.images = JSON.stringify(gallery.split('|').map((s) => s.trim()).filter(Boolean));
  body.isFeatured = bool('featured');
  body.isNew = bool('new');
  body.isVault = bool('vault');
  body.isActive = bool('visible');
  if (body.price !== undefined && body.price <= 0) errors.push('"price" must be more than 0');
  if (body.mrp !== undefined && body.price !== undefined && body.mrp > 0 && body.mrp < body.price) errors.push('"mrp" should not be lower than the price');
  return { body, errors };
}

/**
 * POST /api/products/import  { rows: [{name, brand, price, ...}], dryRun: true|false }
 * Matches existing products by slug (given, or made from brand + name): those are updated, others created.
 * With dryRun it only reports what would happen. Rows with errors are always skipped.
 */
r.post('/import', requireAdmin, express.json({ limit: '10mb' }), async (req, res, next) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) return res.status(400).json({ error: 'The file has no product rows.' });
    if (rows.length > 2000) return res.status(400).json({ error: 'Import up to 2,000 products at a time. Split the file and try again.' });
    const dryRun = req.body.dryRun !== false;

    const existing = await q('SELECT * FROM products');
    const bySlug = new Map(existing.map((p) => [p.slug, p]));
    const seen = new Set();
    const results = [];

    for (const [i, row] of rows.entries()) {
      const { body, errors } = rowToBody(row || {});
      const slug = body.slug ? slugify(body.slug) : (body.brand && body.name ? slugify(`${body.brand}-${body.name}`) : '');
      const current = slug ? bySlug.get(slug) : null;
      if (!current) {
        if (!body.name) errors.push('"name" is required');
        if (!body.brand) errors.push('"brand" is required');
        if (body.price === undefined && !errors.some((e) => e.startsWith('"price"'))) errors.push('"price" is required');
      }
      if (slug && seen.has(slug)) errors.push(`duplicate of an earlier row (${slug})`);
      if (slug) seen.add(slug);
      results.push({ row: i + 2, slug, name: body.name || current?.name || '', brand: body.brand || current?.brand || '', action: errors.length ? 'error' : current ? 'update' : 'create', errors, body, current });
    }

    const summary = {
      create: results.filter((x) => x.action === 'create').length,
      update: results.filter((x) => x.action === 'update').length,
      error: results.filter((x) => x.action === 'error').length,
    };
    const report = results.map(({ row, slug, name, brand, action, errors }) => ({ row, slug, name, brand, action, errors }));
    if (dryRun) return res.json({ dryRun: true, summary, results: report });

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const x of results) {
        if (x.action === 'error') continue;
        const p = productFromBody({ ...x.body, slug: x.slug }, null, x.current || {});
        if (x.current) await conn.query('UPDATE products SET ? WHERE id = ?', [p, x.current.id]);
        else await conn.query('INSERT INTO products SET ?', [p]);
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    res.json({ dryRun: false, summary, results: report });
  } catch (e) { next(e); }
});

/** GET /api/products/:slug — product with related items and reviews. */
r.get('/:slug', async (req, res, next) => {
  try {
    const row = await one('SELECT * FROM products WHERE (slug = ? OR id = ?) AND is_active = 1', [req.params.slug, Number(req.params.slug) || 0]);
    if (!row) return res.status(404).json({ error: 'This timepiece could not be found.' });
    const related = await q(
      'SELECT * FROM products WHERE id <> ? AND is_active = 1 ORDER BY (type = ?) DESC, (brand = ?) DESC, ABS(price - ?) ASC LIMIT 4',
      [row.id, row.type, row.brand, row.price],
    );
    const reviews = await q('SELECT id, author_name AS authorName, rating, comment, created_at AS createdAt FROM reviews WHERE product_id = ? ORDER BY created_at DESC', [row.id]);
    res.json({ product: mapProduct(row), related: related.map(mapProduct), reviews });
  } catch (e) { next(e); }
});

r.post('/:id/reviews', submitLimiter, optionalAuth, async (req, res, next) => {
  try {
    const { rating, comment, authorName } = req.body || {};
    const n = Number(rating);
    if (!(n >= 1 && n <= 5) || !comment?.trim()) return res.status(400).json({ error: 'Please add a rating and a comment.' });
    const name = req.user?.name || authorName?.trim() || 'Guest';
    await q('INSERT INTO reviews (product_id, user_id, author_name, rating, comment) VALUES (?,?,?,?,?)',
      [Number(req.params.id), req.user?.id || null, name, n, comment.trim().slice(0, 1000)]);
    res.status(201).json({ ok: true });
  } catch (e) { next(e); }
});

/* ---------------- Admin ---------------- */

const imageUpload = adminUpload.fields([
  { name: 'image', maxCount: 1 },
  { name: 'tryOnImage', maxCount: 1 },
  { name: 'gallery', maxCount: 8 },
]);
const imageFields = [imageUpload, verifyUploads];

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 180);
}

function productFromBody(body, files, existing = {}) {
  const bool = (v, d) => (v === undefined ? d : v === true || v === 'true' || v === '1' || v === 1);
  const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
  const json = (v, d) => {
    if (v === undefined) return d;
    if (typeof v !== 'string') return v;
    try { return JSON.parse(v); } catch { return d; }
  };
  // An uploaded file wins; otherwise a URL field that was sent (even empty) replaces the stored value.
  const pick = (file, url, current) => fileUrl(file) || (url !== undefined ? (String(url).trim() || null) : current || null);
  const image = pick(files?.image?.[0], body.imageUrl, existing.image);
  const tryOn = pick(files?.tryOnImage?.[0], body.tryOnImageUrl, existing.try_on_image);
  const gallery = (files?.gallery || []).map(fileUrl);
  let images = (json(body.images, null) ?? json(existing.images, null) ?? []).filter((src) => src && src !== existing.image);
  if (gallery.length) images = [...images, ...gallery];
  if (image) images = [image, ...images.filter((src) => src !== image)];
  const stock = num(body.stock, existing.stock ?? 0);
  const requested = body.stockStatus || existing.stock_status || 'in_stock';
  return {
    slug: body.slug ? slugify(body.slug) : existing.slug || slugify(`${body.brand}-${body.name}`),
    name: body.name ?? existing.name,
    brand: body.brand ?? existing.brand,
    type: body.type ?? existing.type ?? 'classic',
    gender: body.gender ?? existing.gender ?? 'unisex',
    price: num(body.price, existing.price),
    mrp: body.mrp === '' ? null : num(body.mrp, existing.mrp ?? null),
    stock,
    stock_status: requested === 'preorder' ? 'preorder' : (body.stockStatus && body.stockStatus !== 'auto' ? body.stockStatus : deriveStockStatus(stock, requested)),
    description: body.description ?? existing.description ?? '',
    specs: JSON.stringify(json(body.specs, null) ?? json(existing.specs, {}) ?? {}),
    tags: JSON.stringify(json(body.tags, null) ?? json(existing.tags, []) ?? []),
    image,
    try_on_image: tryOn,
    images: JSON.stringify(images),
    is_featured: bool(body.isFeatured, !!existing.is_featured) ? 1 : 0,
    is_new: bool(body.isNew, !!existing.is_new) ? 1 : 0,
    is_vault: bool(body.isVault, !!existing.is_vault) ? 1 : 0,
    is_active: bool(body.isActive, existing.is_active === undefined ? true : !!existing.is_active) ? 1 : 0,
  };
}

r.post('/', requireAdmin, imageFields, async (req, res, next) => {
  try {
    const p = productFromBody(req.body, req.files);
    if (!p.name || !p.brand || !(p.price > 0)) return res.status(400).json({ error: 'Name, brand and price are required.' });
    const result = await q('INSERT INTO products SET ?', [p]);
    res.status(201).json({ product: mapProduct(await one('SELECT * FROM products WHERE id = ?', [result.insertId])) });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A product with this slug already exists.' });
    next(e);
  }
});

r.put('/:id', requireAdmin, imageFields, async (req, res, next) => {
  try {
    const existing = await one('SELECT * FROM products WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Product not found.' });
    const p = productFromBody(req.body, req.files, existing);
    await q('UPDATE products SET ? WHERE id = ?', [p, existing.id]);
    res.json({ product: mapProduct(await one('SELECT * FROM products WHERE id = ?', [existing.id])) });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A product with this slug already exists.' });
    next(e);
  }
});

r.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    await q('DELETE FROM products WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default r;
