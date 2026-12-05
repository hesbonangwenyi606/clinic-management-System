'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../lib/api';

type Row = {
  id: string;
  patientNumber?: string;
  firstName?: string;
  lastName?: string;
  visitNumber?: string;
  name?: string;
  batch?: string;
  quantity?: number;
  patient?: { firstName: string; lastName: string };
};

export default function RecordPicker({
  kind,
  name,
  label,
}: {
  kind: 'patients' | 'visits' | 'stock';
  name: string;
  label: string;
}) {
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(1),
    [rows, setRows] = useState<Row[]>([]),
    [selected, setSelected] = useState<Row | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);
  const request = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(-1);
  const describe = (row: Row) =>
    kind === 'patients'
      ? `${row.patientNumber} — ${row.firstName} ${row.lastName}`
      : kind === 'visits'
        ? `${row.visitNumber} — ${row.patient?.firstName} ${row.patient?.lastName}`
        : `${row.name} · ${row.batch} · ${row.quantity} units`;
  useEffect(() => {
    const id = ++request.current;
    const controller = new AbortController();
    setLoading(true);
    const timeout = window.setTimeout(
      async () => {
        try {
          const query = new URLSearchParams({
            search,
            page: String(page),
            pageSize: '25',
            ...(kind === 'visits'
              ? { status: 'OPEN' }
              : kind === 'stock'
                ? { status: 'AVAILABLE' }
                : {}),
          });
          const result = await api<Row[] | { items: Row[] }>(
            `${kind === 'stock' ? '/operations/stock' : '/' + kind}?${query}`,
            { signal: controller.signal },
          );
          if (!controller.signal.aborted && id === request.current) {
            setRows(Array.isArray(result) ? result : result.items);
            setError('');
          }
        } catch (e) {
          if (!controller.signal.aborted && id === request.current) {
            setRows([]);
            setError(e instanceof Error ? e.message : 'Search failed.');
          }
        } finally {
          if (!controller.signal.aborted && id === request.current)
            setLoading(false);
        }
      },
      search ? 250 : 0,
    );
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [kind, search, page]);
  useEffect(() => {
    const form = input.current?.form;
    function reset() {
      input.current?.setCustomValidity('');
      setSearch('');
      setPage(1);
      setSelected(null);
      setExpanded(false);
      setActive(-1);
    }
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, []);
  const pagination = (
    <div className="inline-form">
      <button
        type="button"
        className="quiet-button"
        disabled={page === 1 || loading}
        onClick={() => {
          input.current?.focus();
          setActive(-1);
          setPage((p) => p - 1);
        }}
      >
        Previous
      </button>
      <small>Page {page}</small>
      <button
        type="button"
        className="quiet-button"
        disabled={rows.length < 25 || loading}
        onClick={() => {
          input.current?.focus();
          setActive(-1);
          setPage((p) => p + 1);
        }}
      >
        Next
      </button>
    </div>
  );
  useEffect(() => {
    if (expanded && active >= 0)
      document
        .getElementById(id + '-option-' + active)
        ?.scrollIntoView({ block: 'nearest' });
  }, [active, expanded, id]);
  function select(row: Row) {
    input.current?.setCustomValidity('');
    input.current?.focus();
    setSelected(row);
    setExpanded(false);
    setActive(-1);
  }
  return (
    <div
      className="full record-picker record-picker-combined"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setExpanded(false);
          setActive(-1);
        }
      }}
    >
      <label htmlFor={id}>{label}</label>
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={expanded ? id + '-results' : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          expanded && !loading && rows[active]
            ? id + '-option-' + active
            : undefined
        }
        autoComplete="off"
        placeholder={
          kind === 'stock'
            ? 'Search by name or batch'
            : 'Search by name or number'
        }
        required
        value={selected ? describe(selected) : search}
        onFocus={() => setExpanded(true)}
        onClick={() => setExpanded(true)}
        onInvalid={() =>
          input.current?.setCustomValidity(
            selected ? '' : 'Select a result from the list.',
          )
        }
        onChange={(event) => {
          event.currentTarget.setCustomValidity(
            'Select a result from the list.',
          );
          if (event.target.value !== search || page !== 1) setLoading(true);
          setSelected(null);
          setSearch(event.target.value);
          setPage(1);
          setActive(-1);
          setExpanded(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && expanded) {
            event.preventDefault();
            setExpanded(false);
            setActive(-1);
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setExpanded(true);
            if (!loading && rows.length)
              setActive((previous) =>
                event.key === 'ArrowDown'
                  ? Math.min(previous + 1, rows.length - 1)
                  : Math.max(previous - 1, 0),
              );
          }
          if (event.key === 'Enter' && expanded && !loading && rows[active]) {
            event.preventDefault();
            select(rows[active]);
          }
        }}
      />
      <input type="hidden" name={name} value={selected?.id ?? ''} />
      {expanded && (
        <div className="record-picker-results">
          <div id={id + '-results'} role="listbox" aria-label={label}>
            {!loading &&
              !error &&
              rows.map((row, index) => (
                <div
                  key={row.id}
                  id={id + '-option-' + index}
                  role="option"
                  aria-selected={selected?.id === row.id}
                  data-active={active === index}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => select(row)}
                >
                  {describe(row)}
                </div>
              ))}
          </div>
          {loading && <small role="status">Searching…</small>}
          {!loading && !error && !rows.length && (
            <small role="status">No matches found.</small>
          )}
          {error && (
            <p className="alert error" role="alert">
              {error}
            </p>
          )}
          {(page > 1 || rows.length >= 25) && pagination}
        </div>
      )}
    </div>
  );
}
