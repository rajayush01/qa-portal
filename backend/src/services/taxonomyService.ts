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

export const DEFAULT_LOCATIONS = ['HQ', 'Mumbai', 'Bengaluru', 'Remote'];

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
 * category / department / location, so a rename must follow through or the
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
    case 'location':
      await Promise.all([
        Question.updateMany({ location: from }, { $set: { location: to } }),
        User.updateMany({ location: from }, { $set: { location: to } }),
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
 *  2. Locations: used to be free text. When no location list exists yet it is
 *     built from the values already in questions/users — merging spelling
 *     variants like "mumbai", "Mumbai " — and those rows are rewritten to the
 *     canonical spelling. With no data at all, sensible defaults are used.
 *  3. Order: lists whose entries all have order 0 get a stable alphabetical order.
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

  // 2. Locations
  const locationCount = await Category.countDocuments({ kind: 'location' });
  if (locationCount === 0) {
    const [fromQuestions, fromUsers] = await Promise.all([
      Question.aggregate<{ _id: string; n: number }>([
        { $match: { location: { $type: 'string', $ne: '' } } },
        { $group: { _id: '$location', n: { $sum: 1 } } },
      ]),
      User.aggregate<{ _id: string; n: number }>([
        { $match: { location: { $type: 'string', $ne: '' } } },
        { $group: { _id: '$location', n: { $sum: 1 } } },
      ]),
    ]);

    // key (case/space-insensitive) -> { variants with counts }
    const groups = new Map<string, Map<string, number>>();
    for (const row of [...fromQuestions, ...fromUsers]) {
      const clean = collapse(row._id);
      if (!clean) continue;
      const key = clean.toLowerCase();
      const variants = groups.get(key) ?? new Map<string, number>();
      variants.set(clean, (variants.get(clean) ?? 0) + row.n);
      groups.set(key, variants);
    }

    const canonicals: { name: string; total: number }[] = [];
    for (const variants of groups.values()) {
      const sorted = [...variants.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      canonicals.push({ name: sorted[0][0].slice(0, 60), total: sorted.reduce((n, [, c]) => n + c, 0) });
    }
    canonicals.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

    const names = canonicals.length ? canonicals.map((c) => c.name) : DEFAULT_LOCATIONS;
    await Category.insertMany(names.map((name, i) => ({ kind: 'location', name, isActive: true, order: i + 1 })));

    // Rewrite spelling variants to the canonical value.
    for (const c of canonicals) {
      const pattern = new RegExp(`^\\s*${escapeRegex(c.name).replace(/\s+/g, '\\s+')}\\s*$`, 'i');
      await Promise.all([
        Question.updateMany({ location: pattern, $expr: { $ne: ['$location', c.name] } }, { $set: { location: c.name } }),
        User.updateMany({ location: pattern, $expr: { $ne: ['$location', c.name] } }, { $set: { location: c.name } }),
      ]);
    }
  }

  // 3. Order
  for (const kind of ['category', 'department', 'scope', 'location'] as const) {
    const entries = await Category.find({ kind }).sort({ name: 1 }).select('order');
    if (entries.length > 1 && entries.every((e) => !e.order)) {
      await Category.bulkWrite(
        entries.map((e, i) => ({ updateOne: { filter: { _id: e._id }, update: { $set: { order: i + 1 } } } }))
      );
    }
  }
};
