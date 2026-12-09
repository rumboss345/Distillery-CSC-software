import { ReactNode } from 'react';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  variant?: 'default' | 'danger';
}

export function Modal({ title, onClose, children, wide = false, variant = 'default' }: ModalProps) {
  return (
    <div className="modal-overlay">
      <div className={`modal${wide ? ' modal--wide' : ''}${variant === 'danger' ? ' modal--danger' : ''}`}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
