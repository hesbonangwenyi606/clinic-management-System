# Nginx reverse proxy

Nginx 1.30.7 Alpine runs unprivileged on container ports 8080 and 8443. The startup script validates the configured hostname and matching HTTPS origin, renders the configuration with a fixed substitution list and runs `nginx -t` before serving traffic. Docker DNS refreshes the API and web upstream addresses every 10 seconds, allowing container recreation without reloading the edge.

`/api/v1` and `/api/v1/` route to the API with the original request URI. A `proxy_pass` without a URI preserves the prefix, path, method and query string. Other routes go to the web service. Nginx forwards cookies and download metadata. API response buffering uses bounded memory and avoids writing large responses to temporary files. The front door allows request bodies up to 2 MiB and uses 3-second connection, 30-second send and 60-second upstream read deadlines. Origin and application limits still apply.

The default HTTP server rejects unexpected hosts. The default TLS server rejects unknown SNI. Nginx-generated upstream failures return a controlled 503. Next.js immutable asset headers pass through, and API and web document responses receive `Cache-Control: no-store`. Logs omit request paths and query values and carry an ingress correlation ID and the upstream request ID where available.
