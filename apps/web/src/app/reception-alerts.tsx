'use client';

import { useEffect, useRef, useState } from 'react';
import WorkareaIcon from '../components/workarea-icon';
import { api, ApiError } from '../lib/api';
import { pollWhileVisible } from '../lib/visible-poll';

type RegistrationAlert = {
  id: string;
  name: string;
  patientNumber: string;
  registeredAt: string;
};
type AlertFeed = {
  cursor: { after: string; afterId?: string };
  alerts: RegistrationAlert[];
};
const endpoint = '/patients/reception-alerts';
const time = new Intl.DateTimeFormat('en-KE', {
  timeStyle: 'short',
  timeZone: 'Africa/Nairobi',
});

export default function ReceptionAlerts() {
  const [alerts, setAlerts] = useState<RegistrationAlert[]>([]);
  const queued = useRef(0);
  useEffect(() => {
    let cursor: AlertFeed['cursor'] | undefined;
    let delay = 5000;
    return pollWhileVisible(async (signal) => {
      // The API returns at most 25 alerts. Keep the cursor if the buffer is full.
      if (queued.current > 25) return 5000;
      try {
        const query = new URLSearchParams();
        if (cursor) {
          query.set('after', cursor.after);
          if (cursor.afterId) query.set('afterId', cursor.afterId);
        }
        const feed = await api<AlertFeed>(
          cursor ? `${endpoint}?${query}` : endpoint,
          { signal },
        );
        if (signal.aborted) return null;
        cursor = feed.cursor;
        if (feed.alerts.length) {
          queued.current += feed.alerts.length;
          setAlerts((current) => [...current, ...feed.alerts]);
        }
        delay = 5000;
      } catch (error) {
        if (
          signal.aborted ||
          (error instanceof ApiError && [401, 403].includes(error.status))
        )
          return null;
        delay = Math.min(delay * 2, 30_000);
      }
      return delay;
    });
  }, []);

  const [alert] = alerts;
  return (
    <aside
      className="reception-notifications"
      aria-label="Reception notifications"
    >
      <div role="status" aria-atomic="true">
        {alert && (
          <div className="reception-notification-message">
            <span className="reception-notification-icon">
              <WorkareaIcon area="patient" />
            </span>
            <div>
              <strong>Patient registered at reception</strong>
              <p>
                {alert.name} <span>· {alert.patientNumber}</span>
              </p>
              <small>
                {time.format(new Date(alert.registeredAt))} EAT
                {alerts.length > 1 && ` · ${alerts.length - 1} more`}
              </small>
            </div>
          </div>
        )}
      </div>
      {alert && (
        <button
          type="button"
          className="reception-notification-dismiss"
          aria-label="Dismiss registration alert"
          onClick={() => {
            queued.current--;
            setAlerts((current) => current.slice(1));
          }}
        >
          ×
        </button>
      )}
    </aside>
  );
}
