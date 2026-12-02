import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { applyTheme } from './app/theme';
import { RouterProvider } from './app/router';
import { StoreProvider } from './app/store';
import { ToastProvider } from './components/ui/Toast';
import { isInsideForge, selectRepository } from './data/selectRepository';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/calm.css';
import './styles/art.css';

// Set the colour mode before the first paint so there is no flash.
applyTheme();
// Inside Jira/Confluence, ask the host for its colour mode (Forge theming).
if (isInsideForge()) {
  import('@forge/bridge').then(({ view }) => view.theme.enable()).catch(() => undefined);
}

// Live Forge data inside Atlassian; the labelled sample workspace elsewhere.
selectRepository().then((repository) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ToastProvider>
        <RouterProvider>
          <StoreProvider repository={repository}>
            <App />
          </StoreProvider>
        </RouterProvider>
      </ToastProvider>
    </StrictMode>,
  );
});
