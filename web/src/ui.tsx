import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Icon } from './icons';

type Toast = { id: number; text: string; kind: 'ok' | 'err' | 'info' };
const ToastCtx = createContext<(text: string, kind?: Toast['kind']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <Icon name={t.kind === 'err' ? 'alert' : 'check'} />
            <div className="msg">{t.text}</div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function Dialog({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="dialog-head">
          {title}
          <span className="spacer" />
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function CopyBox({ text, label }: { text: string; label?: string }) {
  const toast = useToast();
  return (
    <div className="field">
      {label && <label>{label}</label>}
      <div style={{ display: 'flex', gap: 6, alignItems: 'stretch' }}>
        <pre className="code" style={{ flex: 1 }}>{text}</pre>
        <button className="icon-btn" title="Copy" onClick={() => navigator.clipboard.writeText(text).then(() => toast('Copied'))}>
          <Icon name="copy" />
        </button>
      </div>
    </div>
  );
}

export function Beats({ statuses, slots = 30 }: { statuses: number[]; slots?: number }) {
  const names = ['st-down', 'st-up', 'st-pending', 'st-maintenance'];
  const pad = Math.max(0, slots - statuses.length);
  return (
    <div className="beats">
      {Array.from({ length: pad }, (_, i) => <i key={`p${i}`} className="empty" />)}
      {statuses.slice(-slots).map((s, i) => <i key={i} className={names[s] ?? 'empty'} />)}
    </div>
  );
}
