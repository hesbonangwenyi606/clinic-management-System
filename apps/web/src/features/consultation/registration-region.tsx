'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import ConsultationRegistration from './registration';

const RegistrationSlot = createContext<
  ((node: HTMLElement | null) => void) | null
>(null);

export function ConsultationRegion({
  account,
  children,
}: {
  account: string;
  children: ReactNode;
}) {
  const client = useQueryClient();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const node = document.createElement('div');
    setHost(node);
    return () => node.remove();
  }, []);
  useLayoutEffect(() => {
    if (!host || !slot) return;
    slot.append(host);
    return () => host.remove();
  }, [host, slot]);
  const invalidate = useCallback(async () => {
    await client.invalidateQueries({ queryKey: ['account', account, 'desk'] });
  }, [account, client]);
  return (
    <RegistrationSlot.Provider value={setSlot}>
      {children}
      {host &&
        createPortal(
          <ConsultationRegistration
            key={account}
            account={account}
            visible={!!slot}
            onConfirmed={invalidate}
          />,
          host,
        )}
    </RegistrationSlot.Provider>
  );
}

export function ConsultationSlot() {
  const attach = useContext(RegistrationSlot);
  if (!attach) return null;
  return <article className="panel" id="register-patient" ref={attach} />;
}
