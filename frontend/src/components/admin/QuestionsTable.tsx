import { motion } from 'framer-motion';
import { Paperclip, Bookmark } from 'lucide-react';
import { Question } from '@/types';
import { StatusBadge } from '@/components/common/StatusBadge';
import { QuestionIdChip } from '@/components/common/QuestionBits';

const fmt = (d: string) => new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const QuestionsTable = ({
  questions,
  onOpen,
  highlightIds = [],
}: {
  questions: Question[];
  onOpen: (q: Question) => void;
  highlightIds?: string[];
}) => {
  return (
  <>
    {/* Desktop table */}
    <div className="hidden overflow-x-auto rounded-2xl border border-ink-700 xl:block">
      <table className="w-full table-fixed break-words text-left text-sm">
        <thead>
          <tr className="border-b border-ink-700 bg-ink-900/80 text-xs uppercase tracking-wide text-ink-400">
            <th className="w-44 px-4 py-3 font-medium">Question ID</th>
            <th className="w-36 px-4 py-3 font-medium">Submitter</th>
            <th className="w-36 px-4 py-3 font-medium">Department</th>
            <th className="px-4 py-3 font-medium">Question</th>
            <th className="w-32 px-4 py-3 font-medium">Submitted</th>
            <th className="w-36 px-4 py-3 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {questions.map((q) => (
            <motion.tr
              key={q._id}
              layout
              onClick={() => onOpen(q)}
              className={`cursor-pointer border-b border-ink-800 transition-colors last:border-0 hover:bg-ink-800/60 ${
                highlightIds.includes(q.questionId) ? 'animate-highlightIn' : ''
              }`}
            >
              <td className="px-4 py-3.5">
                <div className="flex items-center gap-2">
                  <QuestionIdChip id={q.questionId} />
                  {q.sessionFlagged && <Bookmark size={13} className="text-signal-amber" />}
                </div>
              </td>
              <td className="px-4 py-3.5 text-ink-300">{q.isAnonymous ? 'Anonymous' : q.name || '—'}</td>
              <td className="px-4 py-3.5 text-ink-300">
                <div>{q.department}</div>
              </td>
              <td className="px-4 py-3.5">
                <p className="truncate text-ink-200">{q.questionText}</p>
                {q.attachments.length > 0 && (
                  <span className="mt-0.5 flex items-center gap-1 text-xs text-ink-500">
                    <Paperclip size={10} />
                    {q.attachments.length}
                  </span>
                )}
              </td>
              <td className="px-4 py-3.5 text-xs text-ink-400">{fmt(q.createdAt)}</td>
              <td className="px-4 py-3.5">
                <StatusBadge status={q.status} />
              </td>
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>

    {/* Mobile cards */}
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:hidden">
      {questions.map((q) => (
        <motion.button
          layout
          key={q._id}
          onClick={() => onOpen(q)}
          className={`w-full min-w-0 rounded-xl border border-ink-700 bg-ink-900/60 p-4 text-left ${
            highlightIds.includes(q.questionId) ? 'animate-highlightIn' : ''
          }`}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QuestionIdChip id={q.questionId} />
              {q.sessionFlagged && <Bookmark size={13} className="text-signal-amber" />}
            </div>
            <StatusBadge status={q.status} />
          </div>
          <p className="line-clamp-2 break-words text-sm text-ink-100">{q.questionText}</p>
          <div className="mt-2 flex flex-col gap-1 text-xs text-ink-400 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {q.department} · {q.location}
            </span>
            <span>{fmt(q.createdAt)}</span>
          </div>
        </motion.button>
      ))}
    </div>
  </>
  );
};
