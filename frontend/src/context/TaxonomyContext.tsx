import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import toast from 'react-hot-toast';
import { taxonomyApi } from '@/services/endpoints';
import { ScopeOption, TaxonomyEntry } from '@/types';
import { prettifySlug } from '@/constants/scopes';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';

interface TaxonomyValue {
  categories: TaxonomyEntry[];
  departments: TaxonomyEntry[];
  scopes: TaxonomyEntry[];
  locations: TaxonomyEntry[];
  /** Active scopes as { value: slug, label }, in admin order. */
  scopeOptions: ScopeOption[];
  scopeLabel: (slug?: string) => string;
  loading: boolean;
  reload: () => Promise<void>;
}

const noop = async () => undefined;

const TaxonomyContext = createContext<TaxonomyValue>({
  categories: [],
  departments: [],
  scopes: [],
  locations: [],
  scopeOptions: [],
  scopeLabel: (s) => (s ? prettifySlug(s) : 'Other'),
  loading: true,
  reload: noop,
});

/**
 * The single client-side copy of the admin-managed lists. The admin
 * "Options" page, the user's Ask form, every filter and every label read from
 * here, and it refetches whenever the server announces `taxonomy:changed` (or
 * the socket reconnects after a gap), so the two sides can't drift apart.
 */
export const TaxonomyProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const { socket, connected } = useSocket();
  const [data, setData] = useState<Pick<TaxonomyValue, 'categories' | 'departments' | 'scopes' | 'locations'>>({
    categories: [],
    departments: [],
    scopes: [],
    locations: [],
  });
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const { data: res } = await taxonomyApi.list();
      setData({
        categories: res.categories,
        departments: res.departments,
        scopes: res.scopes,
        locations: res.locations,
      });
    } catch {
      toast.error('Could not load the latest options.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setData({ categories: [], departments: [], scopes: [], locations: [] });
      setLoading(true);
      return;
    }
    reload();
  }, [user, reload]);

  // Catch up on anything missed while the socket was down.
  useEffect(() => {
    if (user && connected) reload();
  }, [connected, user, reload]);

  useEffect(() => {
    if (!socket) return;
    socket.on('taxonomy:changed', reload);
    return () => {
      socket.off('taxonomy:changed', reload);
    };
  }, [socket, reload]);

  const value = useMemo<TaxonomyValue>(() => {
    const scopeOptions = data.scopes.filter((s) => s.slug).map((s) => ({ value: s.slug as string, label: s.name }));
    const labels = new Map(scopeOptions.map((o) => [o.value, o.label]));
    return {
      ...data,
      scopeOptions,
      scopeLabel: (slug) => (!slug ? 'Other' : labels.get(slug) ?? (slug === 'other' ? 'Other' : prettifySlug(slug))),
      loading,
      reload,
    };
  }, [data, loading, reload]);

  return <TaxonomyContext.Provider value={value}>{children}</TaxonomyContext.Provider>;
};

export const useTaxonomy = (): TaxonomyValue => useContext(TaxonomyContext);
