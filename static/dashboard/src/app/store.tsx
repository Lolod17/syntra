import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DriftStatus, Settings, Snapshot } from '../domain/types';
import type { ProjectOption } from '../data/contract';
import type { DecideResolutionInput, SyntraRepository } from '../data/repository';
import { useToast } from '../components/ui/Toast';

type LoadState = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; data: Snapshot };

interface Store {
  state: LoadState;
  scanning: boolean;
  reload(): void;
  setDriftStatus(id: string, status: DriftStatus, note?: string): Promise<boolean>;
  decideResolution(input: DecideResolutionInput): Promise<boolean>;
  runScan(): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<boolean>;
  reset(): Promise<void>;
  listProjects(): Promise<ProjectOption[]>;
  explainDrift(id: string): Promise<boolean>;
  retryResolution(id: string): Promise<boolean>;
}

/** How often to refresh while a live sync is queued or running. */
const SYNC_POLL_MS = 5000;
const syncInFlight = (s: Snapshot) => s.sync?.state === 'queued' || s.sync?.state === 'running';

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ repository, children }: { repository: SyntraRepository; children: ReactNode }) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [scanning, setScanning] = useState(false);
  const toast = useToast();
  const repo = useRef(repository).current;

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    repo.load().then(
      (data) => setState({ status: 'ready', data }),
      (e: unknown) => setState({ status: 'error', error: e instanceof Error ? e.message : 'Unknown error' }),
    );
  }, [repo]);

  useEffect(reload, [reload]);

  // While a live sync is in flight, refresh quietly until it finishes, then say how it went.
  const data = state.status === 'ready' ? state.data : null;
  const inFlight = !!data && syncInFlight(data);
  useEffect(() => {
    if (!inFlight) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const next = await repo.load();
        if (cancelled) return;
        setState({ status: 'ready', data: next });
        if (!syncInFlight(next)) {
          if (next.sync?.state === 'failed') toast.show({ tone: 'error', message: next.sync.message ?? 'Sync failed.' });
          else if (next.sync?.counts) toast.show({ tone: 'success', message: `Sync complete: ${next.sync.counts.issues} issues and ${next.sync.counts.pages + next.sync.counts.decisions} pages read.` });
        }
      } catch {
        /* keep the current snapshot; the next poll retries */
      }
    }, SYNC_POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inFlight, data, repo, toast]);

  const listProjects = useCallback(() => repo.listProjects(), [repo]);

  /** Runs a mutation, swaps in the returned snapshot, reports failures as toasts. */
  const mutate = useCallback(
    async (fn: () => Promise<Snapshot>, success?: string): Promise<boolean> => {
      try {
        const data = await fn();
        setState({ status: 'ready', data });
        if (success) toast.show({ tone: 'success', message: success });
        return true;
      } catch (e) {
        toast.show({ tone: 'error', message: e instanceof Error ? e.message : 'Something went wrong.' });
        return false;
      }
    },
    [toast],
  );

  const store = useMemo<Store>(
    () => ({
      state,
      scanning,
      reload,
      setDriftStatus: (id, status, note) =>
        mutate(() => repo.setDriftStatus(id, status, note), `Drift marked as ${status}.`),
      decideResolution: (input) =>
        mutate(
          () => repo.decideResolution(input),
          input.decision === 'approved'
            ? `Approved ${input.approvedChangeIds.length} change${input.approvedChangeIds.length === 1 ? '' : 's'}. Recorded in activity.`
            : 'Resolution rejected. Recorded in activity.',
        ),
      runScan: async () => {
        setScanning(true);
        try {
          const { snapshot, result } = await repo.runScan();
          setState({ status: 'ready', data: snapshot });
          toast.show(
            result.state === 'queued'
              ? { tone: 'success', message: 'Reading Jira and Confluence. Results appear here when the sync finishes.' }
              : result.state === 'in-progress'
                ? { tone: 'success', message: 'A sync is already running.' }
                : { tone: 'success', message: `Scan complete — ${result.checked} requirements checked, ${result.drifting} drifting.` },
          );
        } catch (e) {
          toast.show({ tone: 'error', message: e instanceof Error ? e.message : 'Scan failed.' });
        } finally {
          setScanning(false);
        }
      },
      updateSettings: (patch) => mutate(() => repo.updateSettings(patch), 'Settings saved.'),
      reset: async () => {
        await mutate(() => repo.reset(), 'Sample data restored.');
      },
      listProjects,
      explainDrift: (id) => mutate(() => repo.explainDrift(id), 'AI explanation added. Review it before acting.'),
      retryResolution: (id) => mutate(() => repo.retryResolution(id)),
    }),
    [state, scanning, reload, mutate, repo, toast, listProjects],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used within StoreProvider');
  return s;
}

/** For pages rendered only once data is ready (see AppShell). */
export function useSnapshot(): Snapshot {
  const { state } = useStore();
  if (state.status !== 'ready') throw new Error('Snapshot not ready');
  return state.data;
}
