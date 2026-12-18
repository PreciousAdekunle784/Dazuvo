'use client';

import type { ReactNode } from 'react';

/** A submit button that asks for confirmation before destructive actions. */
export function ConfirmButton({ message, className = 'btn btn--danger btn--sm', children, name, value }: { message: string; className?: string; children: ReactNode; name?: string; value?: string }) {
  return (
    <button
      type="submit"
      className={className}
      name={name}
      value={value}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
