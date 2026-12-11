import { timingSafeEqual } from 'node:crypto';
import { Request, Response } from 'express';
import { monitorEventLoopDelay } from 'node:perf_hooks';

type Series = { count: number; seconds: number; buckets: number[] };
const boundaries = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
const requests = new Map<string, Series>();
const eventLoopDelay = monitorEventLoopDelay({ resolution: 50 });
let activeRequests = 0;
let intervalDelay = 0;
const counters = {
  cms_database_readiness_failures_total: 0,
  cms_authentication_throttled_total: 0,
};
const counterHelp = {
  cms_database_readiness_failures_total:
    'Failed API database readiness probes.',
  cms_authentication_throttled_total:
    'Authentication requests rejected by throttling.',
};
eventLoopDelay.enable();
setInterval(() => {
  intervalDelay = eventLoopDelay.percentile(95) / 1e9;
  eventLoopDelay.reset();
}, 30_000).unref();

export function databaseReadinessFailure() {
  counters.cms_database_readiness_failures_total++;
}

export function authenticationThrottled() {
  counters.cms_authentication_throttled_total++;
}

function safeLabel(value: unknown) {
  return String(value ?? 'unmatched')
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replace(/[\r\n]/g, ' ');
}

export function observeRequest(request: Request, response: Response) {
  if (request.path === '/api/v1/health/metrics') return;
  const started = process.hrtime.bigint();
  activeRequests++;
  response.once('close', () => activeRequests--);
  response.once('finish', () => {
    const route: unknown = request.route?.path;
    const label = JSON.stringify([
      request.method,
      typeof route === 'string' ? route : 'unmatched',
      Math.floor(response.statusCode / 100),
    ]);
    let series = requests.get(label);
    if (!series) {
      series = { count: 0, seconds: 0, buckets: boundaries.map(() => 0) };
      requests.set(label, series);
    }
    const duration = Number(process.hrtime.bigint() - started) / 1e9;
    series.count += 1;
    series.seconds += duration;
    boundaries.forEach((boundary, index) => {
      if (duration <= boundary) series!.buckets[index] += 1;
    });
  });
}

export function metricsAuthorized(header: string | undefined) {
  const expected = process.env.CMS_METRICS_TOKEN;
  const supplied = header?.startsWith('Bearer ') ? header.slice(7) : '';
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function renderMetrics() {
  const revision = process.env.CMS_RELEASE_REVISION ?? '';
  const lines = [
    '# HELP cms_process_uptime_seconds Process uptime in seconds.',
    '# TYPE cms_process_uptime_seconds gauge',
    `cms_process_uptime_seconds ${process.uptime()}`,
    '# HELP cms_process_resident_memory_bytes Resident memory in bytes.',
    '# TYPE cms_process_resident_memory_bytes gauge',
    `cms_process_resident_memory_bytes ${process.memoryUsage().rss}`,
    '# HELP cms_http_active_requests API requests currently in flight.',
    '# TYPE cms_http_active_requests gauge',
    `cms_http_active_requests ${activeRequests}`,
    '# HELP cms_process_event_loop_delay_p95_seconds Process event loop delay p95 in the last sampling interval.',
    '# TYPE cms_process_event_loop_delay_p95_seconds gauge',
    `cms_process_event_loop_delay_p95_seconds ${intervalDelay}`,
  ];
  if (/^[a-f0-9]{40}$/.test(revision))
    lines.push(
      '# HELP cms_release_info Release revision of the running process.',
      '# TYPE cms_release_info gauge',
      `cms_release_info{revision="${revision}"} 1`,
    );
  for (const name of Object.keys(counters) as (keyof typeof counters)[])
    lines.push(
      `# HELP ${name} ${counterHelp[name]}`,
      `# TYPE ${name} counter`,
      `${name} ${counters[name]}`,
    );
  const counts = [
    '# HELP cms_http_requests_total Completed HTTP requests.',
    '# TYPE cms_http_requests_total counter',
  ];
  const durations = [
    '# HELP cms_http_request_duration_seconds HTTP request duration.',
    '# TYPE cms_http_request_duration_seconds histogram',
  ];
  for (const [key, value] of requests) {
    const fields = JSON.parse(key) as [string, string, number];
    const [method, route, status] = fields.map(safeLabel);
    const labels = `method="${method}",route="${route}",status_class="${status}xx"`;
    counts.push(`cms_http_requests_total{${labels}} ${value.count}`);
    boundaries.forEach((boundary, index) => {
      durations.push(
        `cms_http_request_duration_seconds_bucket{${labels},le="${boundary}"} ${value.buckets[index]}`,
      );
    });
    durations.push(
      `cms_http_request_duration_seconds_bucket{${labels},le="+Inf"} ${value.count}`,
      `cms_http_request_duration_seconds_sum{${labels}} ${value.seconds}`,
      `cms_http_request_duration_seconds_count{${labels}} ${value.count}`,
    );
  }
  return [...lines, ...counts, ...durations].join('\n') + '\n';
}
