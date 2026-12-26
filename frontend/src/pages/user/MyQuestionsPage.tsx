import { useEffect, useState, useCallback } from 'react';
import { AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { Inbox, CheckCircle2, Clock } from 'lucide-react';
import { questionApi } from '@/services/endpoints';
import { Question } from '@/types';
import { QuestionCard } from '@/components/user/QuestionCard';
import { QuestionDetailModal } from '@/components/common/QuestionDetailModal';
import { CardSkeleton, EmptyState } from '@/components/common/States';
import { useSocket } from '@/context/SocketContext';

const COPY: Record<string, { title: string; empty: string; icon: JSX.Element }> = {
  all: {
    title: 'My Questions',
    empty: "You haven't submitted any questions yet.",
    icon: <Inbox size={20} />,
  },
  answered: {
    title: 'Answered',
    empty: 'None of your questions have been answered yet.',
    icon: <CheckCircle2 size={20} />,
  },
  unanswered: {
    title: 'Unanswered',
    empty: 'Nothing is waiting on an answer — you\'re all caught up.',
    icon: <Clock size={20} />,
  },
};

export const MyQuestionsPage = ({ status = 'all' }: { status?: 'all' | 'answered' | 'unanswered' }) => {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Question | null>(null);
  const { socket, connected } = useSocket();
  const copy = COPY[status];

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await questionApi.my(status === 'all' ? undefined : status, 1, 50);
      setQuestions(data.questions);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    load();
    // Refetch on (re)connect so answers given while offline show up.
  }, [load, connected]);

  useEffect(() => {
    if (!socket) return;

    const onAnswered = (updated: Question) => {
      toast.success(`Your question ${updated.questionId} has been answered.`, { icon: '🔔' });
      setQuestions((prev) => {
        const exists = prev.some((q) => q.questionId === updated.questionId);
        if (!exists) return prev;
        return prev.map((q) => (q.questionId === updated.questionId ? updated : q));
      });
      setSelected((prev) => (prev?.questionId === updated.questionId ? updated : prev));
    };

    const onUpdated = (updated: Question) => {
      setQuestions((prev) => prev.map((q) => (q.questionId === updated.questionId ? updated : q)));
      setSelected((prev) => (prev?.questionId === updated.questionId ? updated : prev));
    };

    // Renames rewrite the values stored on existing questions.
    const onTaxonomy = () => load();

    socket.on('question:answered', onAnswered);
    socket.on('question:updated', onUpdated);
    socket.on('taxonomy:changed', onTaxonomy);
    return () => {
      socket.off('taxonomy:changed', onTaxonomy);
      socket.off('question:answered', onAnswered);
      socket.off('question:updated', onUpdated);
    };
  }, [socket, load]);

  // Keep live socket updates from leaving a non-matching card in the list.
  const filtered = questions.filter((q) => status === 'all' || q.status === status);

  return (
    <div>
      <h1 className="mb-6 font-display text-xl text-ink-100 sm:text-2xl">{copy.title}</h1>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState icon={copy.icon} title="Nothing here yet" description={copy.empty} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence>
            {filtered.map((q) => (
              <QuestionCard key={q._id} question={q} onOpen={() => setSelected(q)} />
            ))}
          </AnimatePresence>
        </div>
      )}

      <QuestionDetailModal question={selected} onClose={() => setSelected(null)} />
    </div>
  );
};
