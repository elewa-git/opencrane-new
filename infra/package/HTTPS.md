# Manual HTTPS with Nginx

This example uses a prepared Debian host, a domain you control and the package's
existing loopback web forwarder. `chat.example.org` stands for your customer domain.
Nginx is the reverse proxy: it accepts HTTPS and sends requests to the private
package. Only the host's ports 80 and 443 are reachable from the Internet. The
package's databases and loopback ports stay private. This example does not apply
to the shared live pilot host.

Debian's main repository supplies the proxy and certificate tools:

```sh
sudo apt-get update
sudo apt-get install nginx certbot python3-certbot-nginx dnsutils
```

At the domain's DNS provider, an `A` record named `chat` points to the host's public
IPv4 address. This example uses IPv4 only, so there is no `AAAA` record for this
name. An old `AAAA` record can send visitors and certificate checks elsewhere.
These commands show the published addresses; the second returns no addresses:

```sh
dig +short A chat.example.org
dig +short AAAA chat.example.org
```

The prepared host's installer keeps the package web forwarder running. It forwards
`service/web` port 80 to a loopback port. The local package uses `127.0.0.1:25106`
for spare slot 1; a prepared host with a different port uses that port below.
`curl --fail http://127.0.0.1:25106/` returns the website before Nginx is added.
A failed curl means the package or its forwarder needs attention first.

The file `/etc/nginx/sites-available/opencrane` contains the following configuration.
The `map` belongs outside the `server` block. It lets ordinary requests and
WebSocket connections share the same address. WebSockets carry live chat updates.

```nginx
map $http_upgrade $opencrane_connection {
    default upgrade;
    '' close;
}

server {
    listen 80;
    server_name chat.example.org;
    access_log off;

    location / {
        proxy_pass http://127.0.0.1:25106;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $opencrane_connection;
        proxy_read_timeout 3600s;
        proxy_buffering off;
    }
}
```

All paths, including `/auth`, `/api` and `/ws`, go to the same web service.
The disabled access log avoids saving sign-in callback queries. Nginx's
[WebSocket guide](https://nginx.org/en/docs/http/websocket.html) explains the
connection headers. The following commands enable the site and check its syntax:

```sh
sudo ln -s /etc/nginx/sites-available/opencrane /etc/nginx/sites-enabled/opencrane
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx --redirect -d chat.example.org
```

Certbot asks for a contact address and agreement to the certificate service's terms.
It proves control of the domain through port 80, saves the certificate under
`/etc/letsencrypt/live/chat.example.org/` and adds HTTPS and an HTTP redirect to
Nginx. The HTTP redirect stays in place; sign-in starts only after HTTPS works.
The chart's `tlsSecret` setting is currently a checked name only; this path keeps
the certificate on the host and does not send its private key to the package.

Debian's Certbot timer checks for renewal automatically. The Nginx plugin reloads
the certificate after renewal. These commands enable the timer, show its next run
and test renewal without replacing the live certificate:

```sh
sudo systemctl enable --now certbot.timer
systemctl list-timers certbot.timer
sudo certbot renew --dry-run
curl --fail --head https://chat.example.org/
curl --head http://chat.example.org/
```

The HTTPS curl succeeds without a certificate warning. The HTTP curl redirects to
HTTPS. The [Debian Certbot manual](https://manpages.debian.org/bookworm/certbot/certbot.1.en.html)
describes certificate installation and renewal checks. An operator monitors timer
failures and certificate expiry; a failed dry run needs fixing before expiry.

After setup and package installation, a browser opens `https://chat.example.org/claim`
without a certificate warning. Sign-in returns to the same domain. The browser's
Network panel shows a `101 Switching Protocols` response for the signed-in `/ws`
connection, and a chat receives its reply. A `502` response points to the loopback
forwarder; a missing `101` points to the proxy's upgrade settings. Browser checks
use no saved token or callback query in screenshots or logs.
