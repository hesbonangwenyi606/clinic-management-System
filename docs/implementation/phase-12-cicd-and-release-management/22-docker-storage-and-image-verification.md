# Docker storage and image verification

The previous web image export failure remains preserved as historical evidence. This remediation did not retry a full build because the shared root filesystem remained full (about 278 MB available at the final check) and the available safe alternate Docker daemon tooling was absent. No developer-owned image, cache, volume or container was removed.

Read-only metadata inspection found three existing local images labeled with source revision `504cbd30c3f53ede9ce79962086fefa29e90a42c`, platform `linux/amd64`, and runtime user `node`:

| Component  | Image ID                                                                  |                Size | Bounded runtime result                                                    |
| ---------- | ------------------------------------------------------------------------- | ------------------: | ------------------------------------------------------------------------- |
| Web        | `sha256:6ef58c8a0c17810f63b27b75143bf757f8f10d37f8c788f939205dc495d58219` |   662,323,789 bytes | Node 24.19.0; Next.js 15.5.29                                             |
| API/worker | `sha256:1d459cd398a4342fd32b3f5cfd31f8aa89b267525edb8ec455a2fef994e40acc` |   707,199,784 bytes | Node 24.19.0; Prisma 6.19.3; worker entrypoint present                    |
| Migration  | `sha256:fbd388713627c7a12107c54c25846a4749301be2fd244bbc65a27e9a4896edb1` | 1,008,799,274 bytes | Node 24.19.0; migration script, `tsx` loader and bootstrap source present |

The probes ran each image read-only, without network, with an ephemeral `/tmp` and automatic container removal. They verify packaged runtime files and executability only. They do not establish database migration, API/worker service health, image scanning, or production Compose behavior. Full image build and stack verification remain open until isolated Docker storage is available.

Further bounded probes confirmed Node.js `v24.19.0` in all images. Trivy `0.76.2` scanned each actual image using the current downloaded vulnerability database and found zero secret patterns. It reported (web/API/migration respectively) 5/5/3 critical and 61/62/140 high vulnerability findings, plus medium, low and unknown findings. Findings remain visible and the release gate fails closed on unapproved high or critical results. Scanner output is not an exploitability determination. CycloneDX 1.7 SBOMs were generated from the actual image contents, containing 278, 419 and 826 components respectively. These temporary SBOMs were inspected for format and component counts, not published or attested.
