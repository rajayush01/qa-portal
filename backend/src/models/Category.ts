import { Schema, model, Document, Types } from 'mongoose';

/**
 * Every admin-managed dropdown shares this one collection, so the admin
 * console and the user form are always reading the same source of truth.
 *
 *  - category / department: questions store the entry's `name`.
 *  (Location is deliberately NOT here: users type it freely.)
 *  - scope: questions store the entry's stable `slug`; `name` is the label.
 *    (The slug never changes on rename, so old questions keep resolving.)
 */
export const TAXONOMY_KINDS = ['category', 'department', 'scope'] as const;
export type TaxonomyKind = (typeof TAXONOMY_KINDS)[number];

export interface ICategory extends Document {
  _id: Types.ObjectId;
  name: string;
  kind: TaxonomyKind;
  slug?: string; // scope only
  isActive: boolean;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new Schema<ICategory>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    kind: { type: String, enum: TAXONOMY_KINDS, required: true, index: true },
    slug: { type: String, trim: true, lowercase: true },
    isActive: { type: Boolean, default: true },
    order: { type: Number, default: 0, index: true }, // position in dropdowns (admin-controlled)
  },
  { timestamps: true }
);

categorySchema.index({ name: 1, kind: 1 }, { unique: true });
categorySchema.index(
  { kind: 1, slug: 1 },
  { unique: true, partialFilterExpression: { slug: { $type: 'string' } } }
);

export const Category = model<ICategory>('Category', categorySchema);
