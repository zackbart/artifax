function Mark() {
  return (
    <svg viewBox="0 0 32 32" width="16" height="16" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M2 4h28v4H2zM2 12h20v16H2zm4 4v8h12v-8zM26 12h4v10h-4z" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <a className="wordmark" href="/">
      <Mark />
      <span>artifax</span>
    </a>
  );
}
