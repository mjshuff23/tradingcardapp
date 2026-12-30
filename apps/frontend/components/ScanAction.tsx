import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState } from 'react';
import { loginDemo } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { primaryButtonClass, secondaryButtonClass } from '../lib/ui';

export function ScanAction({ header = false }: { header?: boolean }) {
  const { authenticated, demoLoginAvailable, refresh } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!demoLoginAvailable) {
    return (
      <Link className={primaryButtonClass} href={authenticated ? '/scan' : '/login'}>
        {authenticated ? 'Scan a card' : 'Log in to scan'}
      </Link>
    );
  }

  async function startDemo() {
    setBusy(true);
    setError(null);
    try {
      await loginDemo();
      // Leave login/signup before their signed-in redirects run.
      if (router.pathname !== '/scan') await router.push('/scan');
      await refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={header ? secondaryButtonClass : primaryButtonClass}
        onClick={startDemo}
        disabled={busy}
      >
        {busy ? 'Opening scanner…' : header ? 'Demo login' : 'Scan as demo'}
      </button>
      {error ? <span role="alert" className="text-sm text-[var(--danger)]">{error}</span> : null}
    </>
  );
}
