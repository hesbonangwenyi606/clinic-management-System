# Proxy trust and browser security

The API trusts a one-hop proxy only from the assigned Nginx edge IP. Nginx overwrites the forwarding address, protocol, authority, port and real IP. It clears alternate forwarding and rewritten-URL headers. The forwarding address comes from the immediate Nginx client's socket. This topology assumes direct public ingress to Nginx. An additional load balancer would require an approved change to proxy trust.

The production browser uses the same HTTPS origin for the web and API. Existing trusted-origin checks, host-only HttpOnly Secure SameSite Strict cookie handling, privileged MFA and session revocation apply. The edge normalizes HSTS, frame, MIME, referrer and permissions headers. HSTS applies to this host for one year. CSP on web responses remains the tested Next.js policy for frame, object and base URI restrictions. A restrictive script CSP requires a separate staged browser rollout because Next.js hydration includes inline scripts.

Confidential responses and browser documents use no-store. The edge preserves the asset policy for immutable Next.js build assets. The edge omits authentication and callback URLs from request logs.
