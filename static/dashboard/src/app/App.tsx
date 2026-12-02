import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/primitives';
import { EmptyState } from '../components/ui/states';
import { Activity } from '../pages/Activity';
import { AIResolution } from '../pages/AIResolution';
import { ContextGraph } from '../pages/ContextGraph';
import { DriftMonitor } from '../pages/DriftMonitor';
import { ImpactAnalysis } from '../pages/ImpactAnalysis';
import { Overview } from '../pages/Overview';
import { Settings } from '../pages/Settings';
import { Link, useRoute } from './router';
import { useStore } from './store';

function Page() {
  const route = useRoute();
  const { state } = useStore();
  switch (route.name) {
    case 'overview': return <Overview />;
    case 'drifts': return <DriftMonitor />;
    case 'drift': return <DriftMonitor selectedId={route.id} />;
    case 'graph': return <ContextGraph focus={route.focus} />;
    case 'impact': return <ImpactAnalysis id={route.id} />;
    case 'resolution': return <AIResolution id={route.id} />;
    case 'activity': return <Activity />;
    case 'settings': return <Settings key={state.status === 'ready' ? JSON.stringify(state.data.settings) : 's'} />;
    default:
      return (
        <div className="page">
          <Card><EmptyState title="Page not found" description="That link doesn’t match any SYNTRA view." action={<Link to="/overview" className="btn btn--secondary btn--md">Go to overview</Link>} /></Card>
        </div>
      );
  }
}

export function App() {
  return (
    <AppShell>
      <Page />
    </AppShell>
  );
}
