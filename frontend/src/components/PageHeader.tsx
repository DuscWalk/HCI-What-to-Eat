import type { ReactNode } from 'react';

export function PageHeader({ title, summary, actions }: { title: string; summary?: string; actions?: ReactNode }) {
  return <header className="page-heading">
    <div><h1>{title}</h1>{summary && <p className="page-summary">{summary}</p>}</div>
    {actions && <div className="page-heading-actions">{actions}</div>}
  </header>;
}
