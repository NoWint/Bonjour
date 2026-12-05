import { AppProviders } from './shared/utils/composeProviders';
import ZZZAppShell from './shells/zzz/AppShell';
import { ErrorBoundary } from './shells/zzz/components/ErrorBoundary';
import { ToastContainer } from './shells/zzz/components/ui/Toast';

function AppContent() {
  return (
    <ErrorBoundary>
      <ZZZAppShell />
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <AppProviders>
      <AppContent />
      <ToastContainer />
    </AppProviders>
  );
}
