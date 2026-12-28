import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { PHONE_DEMO_FRAME, PhoneDemo } from './PhoneDemo';
import './styles.css';

const appUrl = new URL(window.location.href);
const showPhoneDemo = appUrl.searchParams.get('demo') === 'phone';
if (showPhoneDemo) appUrl.searchParams.delete('demo');

if (window.parent !== window && window.name === PHONE_DEMO_FRAME) {
  document.documentElement.setAttribute('data-phone-demo', '');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {showPhoneDemo ? <PhoneDemo src={appUrl.href} /> : <App />}
  </StrictMode>,
);
