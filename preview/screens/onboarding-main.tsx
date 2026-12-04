import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../entrypoints/onboarding/App';
import { STEPS, type StepId } from '../../components/onboarding/steps';

// `?step=disclosure` opens the wizard at that step (the real entrypoint always starts at the first).
const requested = new URLSearchParams(location.search).get('step');
const initialStep = (STEPS as readonly string[]).includes(requested ?? '')
  ? (requested as StepId)
  : undefined;

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App {...(initialStep ? { initialStep } : {})} />
    </StrictMode>,
  );
}
