import { useEffect, useState } from 'react';
import { StatusPage } from './StatusPage';
import { Admin } from './admin/Admin';

export function navigate(path: string) {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}

export function App() {
  const path = usePath();
  return path.startsWith('/admin') ? <Admin path={path} /> : <StatusPage />;
}
