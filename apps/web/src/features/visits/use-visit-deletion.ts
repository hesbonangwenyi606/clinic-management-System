'use client';
import { useRef } from 'react';
import { api } from '../../lib/api';
import type { Visit } from './visit-types';
export function useVisitDeletion({
  setBusy,
  setError,
  setNotice,
  onChanged,
}: {
  setBusy: (value: boolean) => void;
  setError: (value: string) => void;
  setNotice: (value: string) => void;
  onChanged: () => Promise<void>;
}) {
  const deleting = useRef(false);
  async function deleteVisit(visit: Visit) {
    if (
      deleting.current ||
      !window.confirm(
        'Delete this visit from the Patient Desk? Linked clinical, admission, and billing records will be preserved in the visit history.',
      )
    )
      return;
    deleting.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api<{ deleted: boolean; archived?: boolean }>(
        '/visits/' + visit.id,
        { method: 'DELETE' },
      );
      setNotice(
        result.archived
          ? 'Visit archived and removed from the Patient Desk.'
          : 'Visit deleted.',
      );
      await onChanged();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Unable to delete visit.',
      );
    } finally {
      deleting.current = false;
      setBusy(false);
    }
  }

  return deleteVisit;
}
