import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '../../components/AppShell';
import { CardImage } from '../../components/CardImage';
import { PageHeader } from '../../components/PageHeader';
import { StatusPill } from '../../components/StatusPill';
import {
  actionRowClass,
  cn,
  finePrintClass,
  ghostButtonClass,
  inputClass,
  messageClass,
  pageStackClass,
  primaryButtonClass,
  secondaryButtonClass,
  sectionHeaderClass,
  softSurfaceClass,
  surfaceClass,
  surfaceCopyClass,
  surfaceTitleClass,
} from '../../lib/ui';
import { useAuth } from '../../lib/auth-context';
import { discoverScan, DiscoveryProvider, getScan, ScanResponse } from '../../lib/api';

const API_ORIGIN = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

function toAbsoluteApiUrl(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }

  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }

  return `${API_ORIGIN}${url}`;
}

function formatScanStatus(status: string): string {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(' ');
}

function formatCandidateSet(candidate: ScanResponse['candidates'][number]) {
  return candidate.setName ?? candidate.legacySetText ?? candidate.set ?? 'Unknown set';
}

function suggestedId(scan: ScanResponse) {
  const [first, second] = scan.candidates;
  const signals = first?.diagnostics?.ranking;
  if (!signals || first.score === second?.score) return null;
  if (scan.discovery?.cardNumbers.length && signals.numberBonus <= 0) return null;
  if (scan.discovery?.copyrightYear && first.year !== scan.discovery.copyrightYear) return null;
  return signals.numberBonus > 0 || signals.setBonus > 0 ? first.id : null;
}

export default function ReviewScanPage() {
  const router = useRouter();
  const { user } = useAuth();
  const scanId = useMemo(() => {
    const raw = router.query.scanId;
    if (!raw) {
      return null;
    }

    return Number(Array.isArray(raw) ? raw[0] : raw);
  }, [router.query.scanId]);

  return <Review key={[user?.id, scanId].join('/')} scanId={scanId} />;
}

function Review({ scanId }: { scanId: number | null }) {
  const router = useRouter();
  const { authenticated, loading } = useAuth();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState<DiscoveryProvider | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanResponse | null>(null);
  const [manualId, setManualId] = useState<number | null>(null);
  const selectedCandidateId = manualId ?? (scan ? suggestedId(scan) : null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authenticated || !scanId || Number.isNaN(scanId)) {
      return;
    }

    let stopped = false;
    let failures = 0;
    let poller: ReturnType<typeof setTimeout>;
    const fetchScan = async () => {
      try {
        const payload = await getScan(scanId);
        if (stopped) return;
        failures = 0;
        setError(null);
        setScan(payload);
        setQuery(payload.discovery?.query ?? '');
        if (payload.status === 'QUEUED' || payload.status === 'PROCESSING') {
          poller = setTimeout(fetchScan, 2000);
        }
      } catch (fetchError) {
        if (stopped) return;
        if (++failures <= 3) poller = setTimeout(fetchScan, 1000 * 2 ** (failures - 1));
        else setError((fetchError as Error).message);
      }
    };

    void fetchScan();
    return () => {
      stopped = true;
      clearTimeout(poller);
    };
  }, [authenticated, scanId]);

  const search = async (provider: DiscoveryProvider) => {
    if (!scanId || searching) return;
    setSearching(provider);
    setSearchError(null);
    try {
      const result = await discoverScan(scanId, provider, query.trim());
      setScan(result);
      setManualId(current =>
        result.candidates.some(candidate => candidate.id === current) ? current : null,
      );
    } catch (err) {
      setSearchError((err as Error).message);
    } finally {
      setSearching(null);
    }
  };

  const handleContinue = async () => {
    if (!scanId || selectedCandidateId === null) {
      return;
    }

    try {
      await router.push(`/review/${scanId}/finalize?candidateId=${selectedCandidateId}`);
    } catch (navigationError) {
      setError((navigationError as Error).message);
    }
  };

  const statusTone =
    scan?.status === 'CONFIRMED'
      ? 'success'
      : scan?.status === 'FAILED'
        ? 'danger'
        : scan?.status === 'NEEDS_REVIEW'
          ? 'accent'
          : 'neutral';

  return (
    <AppShell>
      <Head>
        <title>Review Scan | Trading Card App</title>
      </Head>

      <div className={pageStackClass}>
        <PageHeader
          eyebrow="Scan Review"
          title={`Review scan ${scanId ?? '...'}`}
          description="Check the OCR text and compare catalog matches before you save."
          actions={
            <div className={actionRowClass}>
              <StatusPill label={scan ? formatScanStatus(scan.status) : 'Loading'} tone={statusTone} />
              <Link className={ghostButtonClass} href="/scan">
                Scan another
              </Link>
            </div>
          }
        />

        {!loading && !authenticated ? (
          <section className={cn(surfaceClass, 'p-6 sm:p-8')}>
            <h2 className={surfaceTitleClass}>Sign in to review scans</h2>
            <p className={cn(surfaceCopyClass, 'mt-3')}>
              Scan jobs are tied to user profiles, so guests cannot access review or confirmation
              flows.
            </p>
            <div className={cn(actionRowClass, 'mt-5')}>
              <Link className={primaryButtonClass} href="/login">
                Log in
              </Link>
              <Link className={secondaryButtonClass} href="/signup">
                Create account
              </Link>
            </div>
          </section>
        ) : (
          <>
            {error ? <p className={messageClass('error')}>{error}</p> : null}
            {!scan ? <p className={messageClass()}>Loading scan...</p> : null}

            {scan ? (
              <>
                {scan.error ? <p className={messageClass('error')}>Error: {scan.error}</p> : null}
                {(scan.status === 'PROCESSING' || scan.status === 'QUEUED') ? (
                  <section className={cn(surfaceClass, 'p-6')}>
                    <h2 className={surfaceTitleClass}>Processing scan</h2>
                    <p className={cn(surfaceCopyClass, 'mt-3')}>
                      The backend is still working through OCR and candidate lookup. This page will
                      keep polling until the scan is ready.
                    </p>
                  </section>
                ) : null}

                <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
                  <aside className="flex flex-col gap-6">
                    <section className={cn(surfaceClass, 'p-5 sm:p-6')}>
                      <div className={sectionHeaderClass}>
                        <div>
                          <h2 className={surfaceTitleClass}>Uploaded images</h2>
                          <p className={cn(finePrintClass, 'mt-2')}>
                            Reference shots used for OCR and match lookup.
                          </p>
                        </div>
                      </div>

                      <div className="mt-5 grid gap-4">
                        {scan.frontImageUrl ? (
                          <div className={cn(softSurfaceClass, 'p-4')}>
                            <h3 className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                              Front
                            </h3>
                            <CardImage
                              alt="Uploaded front"
                              src={toAbsoluteApiUrl(scan.frontImageUrl) ?? undefined}
                            />
                          </div>
                        ) : null}

                        {scan.backImageUrl ? (
                          <div className={cn(softSurfaceClass, 'p-4')}>
                            <h3 className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                              Back
                            </h3>
                            <CardImage
                              alt="Uploaded back"
                              src={toAbsoluteApiUrl(scan.backImageUrl) ?? undefined}
                            />
                          </div>
                        ) : null}
                      </div>

                      {scan.ocrText ? (
                        <details className="mt-5 rounded-[22px] border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                          <summary className="cursor-pointer text-sm font-semibold text-[var(--text)]">
                            OCR debug text
                          </summary>
                          <p className={cn(finePrintClass, 'mt-3 whitespace-pre-wrap')}>
                            {scan.ocrText}
                          </p>
                        </details>
                      ) : null}
                    </section>
                  </aside>

                  <section className={cn(surfaceClass, 'p-5 sm:p-6')}>
                    {scan.status === 'NEEDS_REVIEW' && scan.discovery ? (
                      <div className="mb-6 grid gap-3 border-b border-[var(--border)] pb-6">
                        <div className={actionRowClass}>
                          <h2 className={surfaceTitleClass}>Find this card</h2>
                          {scan.discovery.cardNumbers.map(number => <StatusPill key={number} label={'#' + number} />)}
                          {scan.discovery.copyrightYear ? <StatusPill label={'© ' + scan.discovery.copyrightYear} /> : null}
                        </div>
                        {scan.discovery.providers.includes('tavily') ? (
                          <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); void search('tavily'); }}>
                            <label className={finePrintClass} htmlFor="search-card">
                              Check the player, card number and year. Only this text goes to Tavily.
                            </label>
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <textarea id="search-card" className={cn(inputClass, 'field-sizing-content min-w-0 resize-y sm:flex-1')}
                                rows={1} maxLength={160}
                                value={query} placeholder="Player, card number or set"
                                onChange={event => setQuery(event.target.value)} />
                              <button className={secondaryButtonClass} type="submit" disabled={!!searching || !query.trim()}>
                                {searching === 'tavily' ? 'Searching…' : 'Search web'}
                              </button>
                            </div>
                          </form>
                        ) : null}
                        {scan.discovery.providers.includes('google_vision') ? (
                          <div className={actionRowClass}>
                            <button className={secondaryButtonClass} type="button" disabled={!!searching}
                              onClick={() => void search('google_vision')}>
                              {searching === 'google_vision' ? 'Searching…' : 'Search by image'}
                            </button>
                            <span className={finePrintClass}>Sends the front preview to Google Vision.</span>
                          </div>
                        ) : null}
                        {!scan.discovery.providers.length ? (
                          <p className={finePrintClass}>Online search is unavailable for this session.</p>
                        ) : null}
                        {searchError ? <p role="alert" className="text-sm text-[var(--danger)]">{searchError}</p> : null}
                        {selectedCandidateId === null && scan.candidates.length > 0 ? (
                          <p role="status" className={finePrintClass}>No clear match. Check the set and number before choosing a card.</p>
                        ) : null}
                      </div>
                    ) : null}
                    <div className={sectionHeaderClass}>
                      <div>
                        <h2 className={surfaceTitleClass}>Candidates</h2>
                        <p className={cn(finePrintClass, 'mt-2')}>
                          Compare the set and number. You can correct the details before saving.
                        </p>
                      </div>
                      <button
                        className={primaryButtonClass}
                        type="button"
                        onClick={handleContinue}
                        disabled={selectedCandidateId === null || !!searching}
                      >
                        Continue to finalize
                      </button>
                    </div>

                    {scan.candidates.length > 0 ? (
                      <div className="mt-6 grid gap-4">
                        {scan.candidates.map((candidate) => {
                          const sources = candidate.sourceHints?.filter(h => h.source === 'web_lookup') ?? [];
                          const webCount = sources.length;
                          const searches = candidate.sourceHints?.filter(h => h.source !== 'web_lookup') ?? [];
                          const sourceImage = toAbsoluteApiUrl(candidate.sourceHints?.find(hint => hint.imageUrl)?.imageUrl);
                          const previewImageUrl = toAbsoluteApiUrl(candidate.catalogImageUrl) ?? sourceImage;

                          return (
                            <article
                              key={candidate.id}
                              className={cn(
                                softSurfaceClass,
                                'grid gap-4 p-4 sm:grid-cols-[120px_minmax(0,1fr)]',
                                selectedCandidateId === candidate.id
                                  ? 'border-[var(--accent)] shadow-[var(--ring)]'
                                  : '',
                              )}
                            >
                              <div className="flex flex-col gap-3">
                                <input
                                  className="h-5 w-5 accent-[var(--accent)]"
                                  type="radio"
                                  aria-label={[candidate.name, formatCandidateSet(candidate), candidate.cardNumber].filter(Boolean).join(" ")}
                                  name="candidate"
                                  checked={selectedCandidateId === candidate.id}
                                  onChange={() => setManualId(candidate.id)}
                                />
                                {previewImageUrl ? (
                                  <CardImage alt={[candidate.name, 'preview'].join(' ')} src={previewImageUrl} fallbackSrc={sourceImage} />
                                ) : candidate.diagnostics?.reference?.source === 'lookup_hint' ? (
                                  <StatusPill label="Web result" tone="accent" />
                                ) : null}
                                {candidate.catalogImageUrl && !sourceImage ? (
                                  <span className="text-center text-xs text-[var(--muted)]">Catalog photo</span>
                                ) : null}
                              </div>

                              <div className="min-w-0">
                                <h3 className="text-xl font-semibold tracking-[-0.04em] text-[var(--text)] [font-family:var(--font-display)]">
                                  {candidate.name}
                                </h3>
                                <div className="mt-4 grid gap-2 text-sm text-[var(--text-soft)] sm:grid-cols-2">
                                  <span>
                                    <strong className="text-[var(--text)]">Player:</strong>{' '}
                                    {candidate.player ?? 'Unknown'}
                                  </span>
                                  <span>
                                    <strong className="text-[var(--text)]">Year / season:</strong>{' '}
                                    {candidate.season ??
                                      (candidate.year ? String(candidate.year) : 'Unknown')}
                                  </span>
                                  <span>
                                    <strong className="text-[var(--text)]">Brand:</strong>{' '}
                                    {candidate.brand ?? 'Unknown'}
                                  </span>
                                  <span>
                                    <strong className="text-[var(--text)]">Set:</strong>{' '}
                                    {formatCandidateSet(candidate)}
                                  </span>
                                  <span>
                                    <strong className="text-[var(--text)]">Card #:</strong>{' '}
                                    {candidate.cardNumber ? `#${candidate.cardNumber}` : 'Unknown'}
                                  </span>
                                  <span>
                                    <strong className="text-[var(--text)]">Sport:</strong>{' '}
                                    {candidate.sport ?? 'Unknown'}
                                  </span>
                                  {candidate.variant ? (
                                    <span className="sm:col-span-2">
                                      <strong className="text-[var(--text)]">Variant:</strong>{' '}
                                      {candidate.variant}
                                    </span>
                                  ) : null}
                                </div>

                                <div className={cn(actionRowClass, 'mt-4')}>
                                  <StatusPill label={`Rank ${candidate.score.toFixed(3)}`} tone="accent" />
                                  <StatusPill
                                    label={`Text overlap ${
                                      candidate.validationScore?.toFixed(3) ?? 'n/a'
                                    }`}
                                  />
                                  <StatusPill label={webCount === 1 ? '1 web source' : webCount + ' web sources'} />
                                </div>

                                {sources.length ? (
                                  <ul className="mt-4 grid gap-2 text-sm text-[var(--text-soft)]">
                                    {sources.map((hint) => (
                                      <li key={`${candidate.id}-${hint.source}-${hint.url}`}>
                                        <a
                                          className="underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text)]"
                                          href={hint.url}
                                          target="_blank"
                                          rel="noreferrer"
                                        >
                                          {hint.title}
                                        </a>
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className={cn(finePrintClass, 'mt-4')}>
                                    No source evidence attached to this candidate.
                                  </p>
                                )}
                                {searches.length ? (
                                  <details className={cn(finePrintClass, 'mt-3')}>
                                    <summary className="cursor-pointer">Search links</summary>
                                    {searches.map(hint => (
                                      <a key={hint.url} className="mt-2 block underline" href={hint.url} target="_blank" rel="noreferrer">
                                        {hint.title}
                                      </a>
                                    ))}
                                  </details>
                                ) : null}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <div className={cn(messageClass(), 'mt-6')}>
                        No candidates are available yet. If the scan failed to identify a card, try
                        a sharper photo or include the back image.
                      </div>
                    )}
                  </section>
                </div>
              </>
            ) : null}
          </>
        )}
      </div>
    </AppShell>
  );
}
