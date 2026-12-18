export function SignOutButton({ className = 'btn btn--secondary', label = 'Sign out', everywhere }: { className?: string; label?: string; everywhere?: boolean }) {
  return (
    <form action="/auth/signout" method="post">
      {everywhere && <input type="hidden" name="scope" value="global" />}
      <button type="submit" className={className}>
        {label}
      </button>
    </form>
  );
}
