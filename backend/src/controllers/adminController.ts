import { Request, Response } from 'express';
import { FilterQuery } from 'mongoose';
import { Category } from '../models/Category';
import { Question, IQuestion } from '../models/Question';
import { ApiError } from '../utils/ApiError';
import { asyncHandler } from '../utils/asyncHandler';
import { requireString } from '../utils/validate';
import { emitQuestionAnswered, emitQuestionUpdated } from '../sockets/index';
import { streamQuestionsExcel } from '../services/excelExportService';
import { FALLBACK_SCOPE, escapeRegex, getScopeLabelMap, prettifySlug } from '../services/taxonomyService';

const DATE_PRESETS: Record<string, () => Date> = {
  today: () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  },
  yesterday: () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    d.setHours(0, 0, 0, 0);
    return d;
  },
  last7: () => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d;
  },
  last30: () => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d;
  },
};

// Shared filter builder so the listing endpoint and the export endpoint
// always interpret the same query params identically.
const buildFilter = (query: Request['query']): FilterQuery<IQuestion> => {
  const filter: FilterQuery<IQuestion> = {};

  const search = (query.search as string | undefined)?.trim();
  if (search) {
    filter.$or = [
      { questionId: { $regex: search, $options: 'i' } },
      { questionText: { $regex: search, $options: 'i' } },
      { name: { $regex: search, $options: 'i' } },
      { department: { $regex: search, $options: 'i' } },
      { location: { $regex: search, $options: 'i' } },
      { category: { $regex: search, $options: 'i' } },
    ];
  }

  const status = query.status as string | undefined;
  if (status && status !== 'all') filter.status = status;

  const department = query.department as string | undefined;
  if (department && department !== 'all') filter.department = department;

  const category = query.category as string | undefined;
  if (category === '__none__') {
    // "Uncategorised": blank or missing category (it is optional).
    filter.$and = [...(filter.$and ?? []), { $or: [{ category: '' }, { category: { $exists: false } }] }];
  } else if (category && category !== 'all') {
    filter.category = category;
  }

  const scope = query.scope as string | undefined;
  if (scope && scope !== 'all') {
    if (scope === FALLBACK_SCOPE) {
      // Legacy questions without a scope count as "other".
      const legacy = [{ scope: 'other' }, { scope: { $exists: false } }];
      filter.$and = [...(filter.$and ?? []), { $or: legacy }];
    } else {
      filter.scope = scope;
    }
  }

  const location = query.location as string | undefined;
  if (location && location !== 'all') {
    // Case/spacing-insensitive so typed variants of one place filter together.
    filter.location = new RegExp(`^\\s*${escapeRegex(location.trim()).replace(/\s+/g, '\\s+')}\\s*$`, 'i');
  }

  const sessionFlagged = query.sessionFlagged as string | undefined;
  if (sessionFlagged === 'true') filter.sessionFlagged = true;

  const datePreset = query.datePreset as string | undefined;
  const from = query.dateFrom as string | undefined;
  const to = query.dateTo as string | undefined;

  if (datePreset === 'yesterday') {
    const start = DATE_PRESETS.yesterday();
    const end = DATE_PRESETS.today();
    filter.createdAt = { $gte: start, $lt: end };
  } else if (datePreset && DATE_PRESETS[datePreset]) {
    filter.createdAt = { $gte: DATE_PRESETS[datePreset]() };
  } else if (from || to) {
    filter.createdAt = {};
    if (from) (filter.createdAt as any).$gte = new Date(from);
    if (to) (filter.createdAt as any).$lte = new Date(to);
  }

  return filter;
};

export const getDashboardStats = asyncHandler(async (_req: Request, res: Response) => {
  const todayStart = DATE_PRESETS.today();

  const [total, unanswered, answered, today] = await Promise.all([
    Question.countDocuments({}),
    Question.countDocuments({ status: 'unanswered' }),
    Question.countDocuments({ status: 'answered' }),
    Question.countDocuments({ createdAt: { $gte: todayStart } }),
  ]);

  res.status(200).json({ success: true, stats: { total, unanswered, answered, today } });
});

export const listQuestions = asyncHandler(async (req: Request, res: Response) => {
  const page = Math.max(parseInt(String(req.query.page ?? '1'), 10), 1);
  const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '25'), 10), 1), 100);
  const filter = buildFilter(req.query);

  const [questions, total] = await Promise.all([
    Question.find(filter)
      .sort({ sessionFlagged: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Question.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    questions,
    pagination: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) },
  });
});

export const getQuestionById = asyncHandler(async (req: Request, res: Response) => {
  const question = await Question.findOne({ questionId: req.params.questionId });
  if (!question) throw ApiError.notFound('Question not found.');
  res.status(200).json({ success: true, question });
});

export const answerQuestion = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();

  const answer = requireString(req.body?.answer, 'Answer', { maxLength: 4000 });

  const question = await Question.findOne({ questionId: req.params.questionId });
  if (!question) throw ApiError.notFound('Question not found.');

  if (question.status === 'answered') {
    throw ApiError.conflict('This question has already been answered.');
  }

  question.answer = answer;
  question.answeredBy = req.user.id as any;
  question.answeredByName = req.user.name;
  question.answeredAt = new Date();
  question.status = 'answered';
  question.answeredInPerson = false;
  question.sessionFlagged = false;
  await question.save();

  emitQuestionAnswered(question);

  res.status(200).json({ success: true, question });
});

// For questions answered verbally during a live session — no written answer
// is required, but the question still needs to be marked Answered so the
// submitter sees it resolved on their dashboard.
export const markAnsweredInPerson = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();

  const question = await Question.findOne({ questionId: req.params.questionId });
  if (!question) throw ApiError.notFound('Question not found.');

  if (question.status === 'answered') {
    throw ApiError.conflict('This question has already been answered.');
  }

  question.answer = undefined;
  question.answeredBy = req.user.id as any;
  question.answeredByName = req.user.name;
  question.answeredAt = new Date();
  question.status = 'answered';
  question.answeredInPerson = true;
  question.sessionFlagged = false;
  await question.save();

  emitQuestionAnswered(question);

  res.status(200).json({ success: true, question });
});

export const flagForLater = asyncHandler(async (req: Request, res: Response) => {
  const question = await Question.findOne({ questionId: req.params.questionId });
  if (!question) throw ApiError.notFound('Question not found.');

  question.sessionFlagged = true;
  await question.save();

  emitQuestionUpdated(question);

  res.status(200).json({ success: true, question });
});

export const exportQuestions = asyncHandler(async (req: Request, res: Response) => {
  const exportAll = req.query.all === 'true';
  const filter = exportAll ? {} : buildFilter(req.query);

  const questions = await Question.find(filter).sort({ createdAt: -1 });
  const scopeLabels = await getScopeLabelMap();
  await streamQuestionsExcel(res, questions, exportAll ? 'all-questions' : 'filtered-questions', scopeLabels);
});

// Filter options for every admin screen. Built from the admin-managed lists
// (so they match the user form exactly, in the same order), followed by any
// value still present on existing questions that is no longer in a list
// (renamed away / removed), so those questions stay reachable by filter.
export const getFacets = asyncHandler(async (_req: Request, res: Response) => {
  const [usedDepartments, usedCategories, usedLocations, usedScopes, taxonomy] = await Promise.all([
    Question.distinct('department'),
    Question.distinct('category'),
    Question.distinct('location'),
    Question.distinct('scope'),
    Category.find().sort({ order: 1, name: 1 }).select('name kind slug isActive').lean(),
  ]);

  const names = (kind: string, used: string[]) => {
    const listed = taxonomy.filter((e) => e.kind === kind && e.isActive).map((e) => e.name);
    const known = new Set(listed);
    const legacy = used.filter((v) => typeof v === 'string' && v.trim() && !known.has(v)).sort((a, b) => a.localeCompare(b));
    return [...listed, ...legacy];
  };

  // Free-text locations: merge spelling variants, most common spelling wins.
  const mergeLocations = (used: string[]) => {
    const groups = new Map<string, string>();
    for (const v of used) {
      if (typeof v !== 'string') continue;
      const clean = v.trim().replace(/\s+/g, ' ');
      if (clean && !groups.has(clean.toLowerCase())) groups.set(clean.toLowerCase(), clean);
    }
    return [...groups.values()].sort((a, b) => a.localeCompare(b));
  };

  const scopeEntries = taxonomy.filter((e) => e.kind === 'scope' && e.slug);
  const labelBySlug = new Map(scopeEntries.map((e) => [e.slug as string, e.name]));
  const listedScopes = scopeEntries.filter((e) => e.isActive).map((e) => ({ value: e.slug as string, label: e.name }));
  const listedSlugs = new Set(listedScopes.map((s) => s.value));
  const legacyScopes = usedScopes
    .filter((v) => typeof v === 'string' && v && !listedSlugs.has(v))
    .sort((a, b) => a.localeCompare(b))
    .map((v) => ({ value: v, label: labelBySlug.get(v) ?? prettifySlug(v) }));

  res.status(200).json({
    success: true,
    facets: {
      departments: names('department', usedDepartments),
      categories: names('category', usedCategories),
      locations: mergeLocations(usedLocations),
      scopes: [...listedScopes, ...legacyScopes],
    },
  });
});

// "Where do most questions come from?" — counts per dimension, honouring the
// same filters as the listing so the admin can slice it (e.g. top categories
// within one scope, or top locations this week).
const INSIGHT_DIMENSIONS = ['scope', 'department', 'category', 'location', 'status'] as const;

export const getInsights = asyncHandler(async (req: Request, res: Response) => {
  const filter = buildFilter(req.query);
  const limit = Math.min(Math.max(parseInt(String(req.query.top ?? '8'), 10), 1), 50);

  const results = await Promise.all(
    INSIGHT_DIMENSIONS.map(async (dim) => {
      const rows = await Question.aggregate([
        { $match: filter as any },
        {
          $group: {
            _id: {
              $cond: [
                { $in: [{ $ifNull: [`$${dim}`, ''] }, ['']] },
                dim === 'scope' ? 'other' : '',
                `$${dim}`,
              ],
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1, _id: 1 } },
        { $limit: limit },
      ]);
      return [dim, rows.map((r) => ({ value: r._id as string, count: r.count as number }))] as const;
    })
  );

  const total = await Question.countDocuments(filter);
  res.status(200).json({ success: true, total, insights: Object.fromEntries(results) });
});
