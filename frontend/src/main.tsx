import { createRoot } from 'react-dom/client';
import { RecordsPage } from './features/records/RecordsPage';
import './styles.css';

createRoot(document.getElementById('root')!).render(<RecordsPage />);
