import { Request, Response } from 'express';
import { Question } from '../models/Question';
import { ApiError } from '../utils/ApiError';
import { asyncHandler } from '../utils/asyncHandler';
import { requireString, parseBoolean } from '../utils/validate';
import { generateQuestionId } from '../services/questionIdService';
import { findActiveEntry } from '../services/taxonomyService';
import { emitNewQuestion } from '../sockets/index';
import path from 'path';

export const createQuestion = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();

  const isAnonymous = parseBoolean(req.body?.isAnonymous);
  const questionText = requireString(req.body?.questionText, 'Question', { maxLength: 1000 });

  // Every dropdown value must be a currently active admin-defined option, so a
  // stale or hand-crafted request can never create a value the admin console
  // doesn't know about. The stored value is always the canonical one.
  const departmentEntry = await findActiveEntry('department', requireString(req.body?.department, 'Department'));
  if (!departmentEntry) throw ApiError.badRequest('That department is no longer available. Please refresh and choose again.');

  const scopeEntry = await findActiveEntry('scope', requireString(req.body?.scope, 'Scope'));
  if (!scopeEntry || !scopeEntry.slug) throw ApiError.badRequest('Scope must be from the list.');

  const locationEntry = await findActiveEntry('location', requireString(req.body?.location, 'Location'));
  if (!locationEntry) throw ApiError.badRequest('That location is no longer available. Please refresh and choose again.');

  // Category is optional, but when given it must exist.
  const rawCategory = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
  let category = '';
  if (rawCategory) {
    const categoryEntry = await findActiveEntry('category', rawCategory);
    if (!categoryEntry) throw ApiError.badRequest('That category is no longer available. Please refresh and choose again.');
    category = categoryEntry.name;
  }

  const department = departmentEntry.name;
  const scope = scopeEntry.slug;
  const location = locationEntry.name;

  let name: string | undefined;
  if (!isAnonymous) {
    name = requireString(req.body?.name, 'Name');
  }

  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const attachments = files.map((f) => ({
    fileName: f.filename,
    originalName: f.originalname,
    mimeType: f.mimetype,
    size: f.size,
    path: path.basename(f.path),
  }));

  const questionId = await generateQuestionId();

  const question = await Question.create({
    questionId,
    userId: req.user.id,
    isAnonymous,
    name: isAnonymous ? undefined : name,
    department,
    scope,
    location,
    category,
    questionText,
    attachments,
    status: 'unanswered',
  });

  emitNewQuestion(question);

  res.status(201).json({ success: true, question });
});

export const getMyQuestions = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();

  const page = Math.max(parseInt(String(req.query.page ?? '1'), 10), 1);
  const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '20'), 10), 1), 100);
  const status = req.query.status as string | undefined;
  const scope = req.query.scope as string | undefined;

  const filter: Record<string, unknown> = { userId: req.user.id };
  if (status && status !== 'all') filter.status = status;
  if (scope && scope !== 'all') {
    // Questions created before scope existed have no value — treat them as "other".
    if (scope === 'other') {
      filter.$or = [{ scope: 'other' }, { scope: { $exists: false } }];
    } else {
      filter.scope = scope;
    }
  }

  const [questions, total] = await Promise.all([
    Question.find(filter)
      .sort({ createdAt: -1 })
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

export const getMyQuestionById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();

  const question = await Question.findOne({
    questionId: req.params.questionId,
    userId: req.user.id,
  });
  if (!question) throw ApiError.notFound('Question not found.');

  res.status(200).json({ success: true, question });
});
