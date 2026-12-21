// Scopes, departments, categories and locations are all admin-managed and
// served by the API — see context/TaxonomyContext. Nothing about them is
// hardcoded here any more; this file only holds display helpers.

// Category is optional — blank means the submitter didn't pick one.
export const categoryLabel = (category?: string) => (category && category.trim() ? category : 'Uncategorised');

/** "se-forge" -> "Se Forge": fallback label for a scope slug the admin has since removed. */
export const prettifySlug = (slug: string) =>
  slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
