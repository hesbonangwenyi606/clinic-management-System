# Reference Linux server setup

Ubuntu Server 24.04 LTS is the reference host. The application requires ordinary Linux containers, Docker Engine and the Docker Compose plugin. Run these steps on an approved installation host from an administrative session with console recovery available. The commands here describe host preparation. [Ubuntu 24.04 release notes](https://documentation.ubuntu.com/release-notes/24.04/)

1. Apply approved OS and firmware updates. Confirm architecture, storage headroom and clock synchronization with the commands below. Review `unattended-upgrades` and agree on a reboot window. [Ubuntu security updates](https://documentation.ubuntu.com/security/security-updates/)
2. Install Docker Engine and the Compose plugin from Docker's signed repository for Noble. Record Engine and Compose versions and verify they meet the versions listed in the [Compose report](04-production-docker-compose.md). Preserve the local Unix socket permissions. Docker group membership grants effectively privileged host access, so limit assignment to authorized operators. [Docker Engine installation](https://docs.docker.com/engine/install/ubuntu/) · [Docker post-installation](https://docs.docker.com/engine/install/linux-postinstall/)
3. Create a named administrative user with appropriate sudo access. Add its public SSH key to `authorized_keys`, with directory mode 0700 and file mode 0600. Validate key-based access and sudo from a second session. Keep the original session available while testing changes.
4. With console recovery and a verified second key session, set `PermitRootLogin no`, `PasswordAuthentication no` and `KbdInteractiveAuthentication no` if the approved access model uses keys exclusively. Validate syntax and effective settings before reloading SSH. Test a fresh session again before closing the original session. Recovery uses the host console or the retained session to restore the previous approved settings.
5. Restrict ingress at the host and provider perimeter. With an authorized SSH network and confirmed SSH port, apply the default-deny policy below. Preserve outbound connections needed by host updates, certificate renewal and the separately approved SMTP provider. Account for IPv6 wherever the host or domain enables it.

```sh
uname -m
timedatectl status
systemctl is-active systemd-timesyncd
df -h
df -ih
docker version
docker compose version
systemctl is-enabled docker
sudo sshd -t
sudo sshd -T
sudo systemctl reload ssh
```

After installing Docker's signed Noble repository on the new host, apply the reviewed package updates, install runtime components and verify startup:

```sh
sudo apt update
sudo apt upgrade
sudo apt install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
docker info --format '{{.ServerVersion}} {{.Driver}}'
```

On the approved host, set `ADMIN_CIDR` to the authorized management subnet before running:

```sh
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from "${ADMIN_CIDR:?set the authorized management subnet}" to any port 22 proto tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status verbose
```

Docker can route published traffic before UFW processes it. Verify actual published ports with `docker ps` and compare the host ruleset with the approved topology. On a Docker daemon using the iptables backend inspect `DOCKER-USER` where present and verify filtering from a second host. For a different firewall backend use the daemon-specific forwarding instructions and test the equivalent path. An isolated provider firewall can complement host enforcement. Protect the Docker socket and keep it local. [Docker packet filtering](https://docs.docker.com/engine/network/packet-filtering-firewalls/) · [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)

After a planned reboot, confirm Docker starts and use the approved release configuration and the runbook's Compose wrapper. The bounded `on-failure:3` policies do not start application services after a daemon restart. Start the existing release explicitly, then verify named volumes, HTTPS, readiness and worker progress. Run migrations only in the release procedure.

```sh
compose up -d --no-build --wait db redis
compose up -d --no-build --wait api worker web nginx
```

Keep deployment configuration in a protected per-clinic directory outside the source tree, with secret files readable only by the required services and authorized administrators. The production certificate bootstrap and volume inspection steps are in the [deployment runbook](20-deployment-and-rollback-runbook.md).
