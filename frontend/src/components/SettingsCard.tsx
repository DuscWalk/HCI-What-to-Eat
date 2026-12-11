import { useId, type ReactNode } from 'react';

export function SettingsCard({
  title,
  description,
  icon,
  tone = 'brand',
  children,
}: {
  title: string;
  description?: string;
  icon: ReactNode;
  tone?: 'brand' | 'amber' | 'green' | 'rose';
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={`card card--${tone}`} aria-labelledby={id}>
      <header className="card-head">
        <span className="card-icon" aria-hidden="true">{icon}</span>
        <div className="card-heading">
          <h2 id={id}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
      </header>
      <div className="card-body">{children}</div>
    </section>
  );
}
