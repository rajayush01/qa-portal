import { Request, Response } from 'express';
import { Category, TAXONOMY_KINDS, TaxonomyKind } from '../models/Category';
import { ApiError } from '../utils/ApiError';
import { asyncHandler } from '../utils/asyncHandler';
import { requireString } from '../utils/validate';
import { emitTaxonomyChanged } from '../sockets/index';
import { FALLBACK_SCOPE, cascadeRename, escapeRegex, slugify } from '../services/taxonomyService';

const parseKind = (value: unknown): TaxonomyKind | null =>
  typeof value === 'string' && (TAXONOMY_KINDS as readonly string[]).includes(value) ? (value as TaxonomyKind) : null;

// Case-insensitive duplicate check so "mumbai" and "Mumbai" can't coexist.
const findDuplicate = (kind: TaxonomyKind, name: string, excludeId?: string) =>
  Category.findOne({
    kind,
    name: new RegExp(`^${escapeRegex(name)}$`, 'i'),
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  });

// Every active option for all four dropdowns, in admin-defined order. The user
// form and every admin screen read from this one response.
export const listTaxonomy = asyncHandler(async (_req: Request, res: Response) => {
  const entries = await Category.find({ isActive: true }).sort({ order: 1, name: 1 });
  const byKind = (kind: TaxonomyKind) => entries.filter((e) => e.kind === kind);
  res.status(200).json({
    success: true,
    categories: byKind('category'),
    departments: byKind('department'),
    scopes: byKind('scope'),
    locations: byKind('location'),
  });
});

export const createTaxonomyEntry = asyncHandler(async (req: Request, res: Response) => {
  const name = requireString(req.body?.name, 'Name', { maxLength: 60 });
  const kind = parseKind(req.body?.kind);
  if (!kind) throw ApiError.badRequest('kind must be one of: category, department, scope, location.');

  if (await findDuplicate(kind, name)) throw ApiError.conflict(`"${name}" already exists.`);

  let slug: string | undefined;
  if (kind === 'scope') {
    const base = slugify(name);
    slug = base;
    for (let n = 2; await Category.exists({ kind, slug }); n++) slug = `${base}-${n}`;
  }

  // New entries go to the end of their list.
  const last = await Category.findOne({ kind }).sort({ order: -1 }).select('order');
  const entry = await Category.create({ name, kind, slug, isActive: true, order: (last?.order ?? 0) + 1 });
  emitTaxonomyChanged();
  res.status(201).json({ success: true, entry });
});

export const updateTaxonomyEntry = asyncHandler(async (req: Request, res: Response) => {
  const entry = await Category.findById(req.params.id);
  if (!entry) throw ApiError.notFound('Entry not found.');

  const previousName = entry.name;

  if (req.body?.name !== undefined) {
    const name = requireString(req.body.name, 'Name', { maxLength: 60 });
    if (await findDuplicate(entry.kind, name, entry._id.toString())) {
      throw ApiError.conflict(`"${name}" already exists.`);
    }
    entry.name = name;
  }
  if (req.body?.isActive !== undefined) {
    const active = Boolean(req.body.isActive);
    if (!active && entry.kind === 'scope' && entry.slug === FALLBACK_SCOPE) {
      throw ApiError.badRequest('The "Other" scope is the built-in fallback and cannot be disabled.');
    }
    entry.isActive = active;
  }
  await entry.save();

  // Existing questions / user profiles follow the rename.
  await cascadeRename(entry.kind, previousName, entry.name);

  emitTaxonomyChanged();
  res.status(200).json({ success: true, entry });
});

export const deleteTaxonomyEntry = asyncHandler(async (req: Request, res: Response) => {
  const entry = await Category.findById(req.params.id);
  if (!entry) throw ApiError.notFound('Entry not found.');
  if (entry.kind === 'scope' && entry.slug === FALLBACK_SCOPE) {
    throw ApiError.badRequest('The "Other" scope is the built-in fallback and cannot be removed.');
  }
  await entry.deleteOne();
  emitTaxonomyChanged();
  res.status(200).json({ success: true, message: 'Deleted.' });
});

// Persist a new dropdown order. `ids` is the full list for one kind, top to bottom.
export const reorderTaxonomy = asyncHandler(async (req: Request, res: Response) => {
  const kind = parseKind(req.body?.kind);
  const ids = req.body?.ids;
  if (!kind || !Array.isArray(ids) || ids.some((i) => typeof i !== 'string')) {
    throw ApiError.badRequest('kind and ids are required.');
  }
  if (new Set(ids).size !== ids.length) throw ApiError.badRequest('Duplicate ids.');

  const existing = await Category.find({ kind }).select('_id');
  const valid = new Set(existing.map((e) => e._id.toString()));
  if (ids.some((i: string) => !valid.has(i))) throw ApiError.badRequest('Unknown entry in list.');

  await Category.bulkWrite(
    ids.map((id: string, idx: number) => ({
      updateOne: { filter: { _id: id }, update: { $set: { order: idx + 1 } } },
    }))
  );
  emitTaxonomyChanged();
  res.status(200).json({ success: true });
});
