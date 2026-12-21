export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  department?: string;
  location?: string;
}

export type QuestionStatus = 'unanswered' | 'answered' | 'archived';
// Scopes are admin-managed; a question stores the scope's slug.
export type QuestionScope = string;

export interface Attachment {
  fileName: string;
  originalName: string;
  mimeType: string;
  size: number;
}

export interface Question {
  _id: string;
  questionId: string;
  userId: string;
  isAnonymous: boolean;
  name?: string | null;
  department: string;
  scope: QuestionScope;
  location: string;
  category: string;
  questionText: string;
  attachments: Attachment[];
  status: QuestionStatus;
  answer?: string;
  answeredBy?: string;
  answeredByName?: string;
  answeredAt?: string;
  answeredInPerson?: boolean;
  sessionFlagged: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DashboardStats {
  total: number;
  unanswered: number;
  answered: number;
  today: number;
}

export type TaxonomyKind = 'category' | 'department' | 'scope' | 'location';

export interface TaxonomyEntry {
  _id: string;
  name: string;
  kind: TaxonomyKind;
  slug?: string; // scopes only: the value stored on questions
  isActive: boolean;
}

export interface ScopeOption {
  value: string;
  label: string;
}

export interface Facets {
  departments: string[];
  categories: string[];
  locations: string[];
  scopes: ScopeOption[];
}

export interface InsightRow {
  value: string;
  count: number;
}
export type InsightDimension = 'scope' | 'department' | 'category' | 'location' | 'status';
export interface Insights {
  total: number;
  insights: Record<InsightDimension, InsightRow[]>;
}

export interface AdminFilters {
  search?: string;
  status?: string;
  department?: string;
  category?: string;
  scope?: string;
  location?: string;
  datePreset?: string;
  page?: number;
  limit?: number;
  sessionFlagged?: string;
}
