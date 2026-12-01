'use client';

import { useEffect, useState } from 'react';
import WorkareaIcon from '../components/workarea-icon';
import { api, ApiError } from '../lib/api';

type RegistrationAlert = { id: string; name: string; patientNumber: string; registeredAt: string };
type AlertFeed = { cursor: { after: string; afterId?: string }; alerts: RegistrationAlert[] };
const endpoint = '/patients/reception-alerts';
const time = new Intl.DateTimeFormat('en-KE', {timeStyle:'short',timeZone:'Africa/Nairobi'});

export default function ReceptionAlerts() {
  const [alerts, setAlerts] = useState<RegistrationAlert[]>([]);
  useEffect(()=>{
    const controller = new AbortController();
    let cursor: AlertFeed['cursor'] | undefined;
    let timer: number;
    async function poll() {
      try {
        const query = new URLSearchParams();
        if (cursor) {
          query.set('after', cursor.after);
          if (cursor.afterId) query.set('afterId', cursor.afterId);
        }
        const feed = await api<AlertFeed>(cursor ? `${endpoint}?${query}` : endpoint, {signal:controller.signal});
        if (controller.signal.aborted) return;
        cursor = feed.cursor;
        if (feed.alerts.length) setAlerts(current=>[...current,...feed.alerts]);
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return;
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 5_000);
    }
    void poll();
    return ()=>{
      controller.abort();
      window.clearTimeout(timer);
    };
  },[]);

  const [alert] = alerts;
  return <aside className="reception-notifications" aria-label="Reception notifications">
    <div role="status" aria-atomic="true">
      {alert && <div className="reception-notification-message">
        <span className="reception-notification-icon"><WorkareaIcon area="patient" /></span>
        <div>
          <strong>Patient registered at reception</strong>
          <p>{alert.name} <span>· {alert.patientNumber}</span></p>
          <small>{time.format(new Date(alert.registeredAt))} EAT{alerts.length > 1 && ` · ${alerts.length - 1} more`}</small>
        </div>
      </div>}
    </div>
    {alert && <button type="button" className="reception-notification-dismiss" aria-label="Dismiss registration alert"
      onClick={()=>setAlerts(current=>current.slice(1))}>×</button>}
  </aside>;
}
