import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

export const FullScreenLoader = () => {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-ink-950 px-4 text-center">
      <Loader2 className="animate-spin text-accent-400" size={28} />
      {slow && <p className="text-sm text-ink-400">Waking up the server, this can take up to a minute.</p>}
    </div>
  );
};
