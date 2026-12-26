'use client';

import { useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import styles from './directory-search.module.css';

export function focusDirectoryResults() {
  const start = document.getElementById('directory-results');
  start?.focus({ preventScroll: true });
  start?.scrollIntoView({ block: 'start' });
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  className?: string;
  onSubmit?: (value: string) => void;
};

export function DirectorySearch({ value, onChange, placeholder, label, className, onSubmit }: Props) {
  const input = useRef<HTMLInputElement>(null);
  // Keep an unfinished IME selection out of the URL and results.
  const [draft, setDraft] = useState<string | null>(null);
  const displayed = draft ?? value;

  function clear() {
    setDraft(null);
    onChange('');
    input.current?.focus({ preventScroll: true });
  }

  return (
    <div className={`${styles.field} ${className ?? ''}`}>
      <Search size={19} aria-hidden="true" />
      <input
        ref={input}
        aria-label={label}
        placeholder={placeholder}
        value={displayed}
        enterKeyHint="search"
        onCompositionStart={event => setDraft(event.currentTarget.value)}
        onCompositionEnd={event => {
          setDraft(null);
          onChange(event.currentTarget.value);
        }}
        onChange={event => {
          if (draft !== null) setDraft(event.currentTarget.value);
          else onChange(event.currentTarget.value);
        }}
        onKeyDown={event => {
          if (draft !== null || event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Escape' && value) {
            event.preventDefault();
            event.stopPropagation();
            clear();
          } else if (event.key === 'Enter' && onSubmit) {
            event.preventDefault();
            onSubmit(event.currentTarget.value);
          }
        }}
      />
      {displayed && (
        <button type="button" aria-label="清空搜索" onClick={clear}>
          <X size={17} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
