import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {AuthSubscriptionProvider} from './context/AuthSubscriptionContext.tsx';
import './index.css';

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <ErrorBoundary>
      <AuthSubscriptionProvider>
        <App />
      </AuthSubscriptionProvider>
    </ErrorBoundary>
  );
}
