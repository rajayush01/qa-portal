import { Category, TaxonomyKind } from '../models/Category';
import { Question } from '../models/Question';
import { User } from '../models/User';

/** Slug of the built-in fallback scope. It cannot be removed or deactivated. */
export const FALLBACK_SCOPE = 'other';

export const DEFAULT_SCOPES: { slug: string; name: string }[] = [
  { slug: 'one-earth', name: 'One Earth' },
  { slug: 'other-offices', name: 'Other Offices' },
  { slug: 'project-sites', name: 'Project Sites' },
  { slug: 'oms-sites', name: 'OMS Sites' },
  { slug: 'manufacturing-plant', name: 'Manufacturing Plant' },
  { slug: 'international', name: 'International' },
  { slug: 'se-forge', name: 'SE FORGE' },
  { slug: 'renom-energy', name: 'Renom Energy' },
  { slug: FALLBACK_SCOPE, name: 'Other' },
];

export const slugify = (name: string): string =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'scope';

/** "se-forge" -> "Se Forge": last-resort label for a slug that has no entry. */
export const prettifySlug = (slug: string): string =>
  slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const collapse = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** slug -> label for every scope entry (active or not), plus the fallback. */
export const getScopeLabelMap = async (): Promise<Record<string, string>> => {
  const entries = await Category.find({ kind: 'scope' }).select('name slug').lean();
  const map: Record<string, string> = { [FALLBACK_SCOPE]: 'Other' };
  for (const e of entries) if (e.slug) map[e.slug] = e.name;
  return map;
};

/**
 * The entry a submitted value must resolve to, or null if the value is not a
 * currently active option. Scopes match on slug, everything else on name.
 */
export const findActiveEntry = async (kind: TaxonomyKind, value: string) =>
  kind === 'scope'
    ? Category.findOne({ kind, slug: value, isActive: true })
    : Category.findOne({ kind, name: value, isActive: true });

/**
 * Rename propagation: questions (and user profiles) store the *name* of a
 * category / department, so a rename must follow through or the
 * old rows would silently drift out of sync with the dropdowns. Scopes are
 * stored by slug, which never changes, so they need nothing.
 */
export const cascadeRename = async (kind: TaxonomyKind, from: string, to: string): Promise<void> => {
  if (from === to) return;
  switch (kind) {
    case 'category':
      await Question.updateMany({ category: from }, { $set: { category: to } });
      break;
    case 'department':
      await Promise.all([
        Question.updateMany({ department: from }, { $set: { department: to } }),
        User.updateMany({ department: from }, { $set: { department: to } }),
      ]);
      break;
    default:
      break;
  }
};

/**
 * Idempotent bring-up, run on every server start (and by `npm run seed` /
 * `npm run sync-taxonomy`). It never deletes anything and never resurrects
 * an entry an admin removed:
 *
 *  1. Scopes: seeded once (when none exist); the fallback scope is always kept.
 *  2. Order: lists whose entries all have order 0 get a stable alphabetical order.
 */
export const syncTaxonomy = async (): Promise<void> => {
  // 1. Scopes
  const scopeCount = await Category.countDocuments({ kind: 'scope' });
  if (scopeCount === 0) {
    await Category.insertMany(
      DEFAULT_SCOPES.map((s, i) => ({ kind: 'scope', name: s.name, slug: s.slug, isActive: true, order: i + 1 }))
    );
  } else {
    const hasFallback = await Category.exists({ kind: 'scope', slug: FALLBACK_SCOPE });
    if (!hasFallback) {
      const last = await Category.findOne({ kind: 'scope' }).sort({ order: -1 }).select('order');
      const nameTaken = await Category.exists({ kind: 'scope', name: 'Other' });
      await Category.create({
        kind: 'scope',
        name: nameTaken ? 'Other (general)' : 'Other',
        slug: FALLBACK_SCOPE,
        isActive: true,
        order: (last?.order ?? 0) + 1,
      });
    }
    // The fallback must always be selectable.
    await Category.updateOne({ kind: 'scope', slug: FALLBACK_SCOPE, isActive: false }, { $set: { isActive: true } });
  }

  // 2. Order
  for (const kind of ['category', 'department', 'scope'] as const) {
    const entries = await Category.find({ kind }).sort({ name: 1 }).select('order');
    if (entries.length > 1 && entries.every((e) => !e.order)) {
      await Category.bulkWrite(
        entries.map((e, i) => ({ updateOne: { filter: { _id: e._id }, update: { $set: { order: i + 1 } } } }))
      );
    }
  }
};

/** Trim and collapse whitespace in a typed location. */
export const cleanLocation = (raw: string): string => collapse(raw);

/**
 * Locations are free text, so "mumbai" / "Mumbai " / "MUMBAI" would otherwise
 * be three different values. A new location reuses the spelling already on
 * existing questions if one matches ignoring case and spacing.
 */
export const canonicalLocation = async (typed: string): Promise<string> => {
  const clean = cleanLocation(typed);
  const pattern = new RegExp(`^\\s*${escapeRegex(clean).replace(/\s+/g, '\\s+')}\\s*$`, 'i');
  const existing = await Question.findOne({ location: pattern }).sort({ createdAt: 1 }).select('location').lean();
  return existing ? cleanLocation(existing.location) : clean;
};
