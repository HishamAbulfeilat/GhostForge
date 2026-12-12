# Run Ghost Forge on your own Linux server

This runs the web UI in one Docker container, listening on 127.0.0.1:3002, with a
reverse proxy (for example Caddy) in front for HTTPS. The terminal page and the Mac
bridge need a desktop machine and are not part of this setup.

## First setup
1. Clone the repo next to a deploy folder:
   `git clone https://github.com/HishamAbulfeilat/GhostForge.git ~/ghostforge`
2. `mkdir ~/ghostforge-deploy && cp ~/ghostforge/deploy/server/docker-compose.yml ~/ghostforge-deploy/`
3. Create `~/ghostforge-deploy/.env` (`chmod 600`) with:
   - `AUTH_SECRET=` a long random string (`openssl rand -hex 32`)
   - `ACCESS_PIN=` your sign-in PIN, 8 characters or more
   - optional AI keys: `OPENROUTER_API_KEY=` or `GOOGLE_GENERATIVE_AI_API_KEY=`
4. `cd ~/ghostforge-deploy && docker compose up -d --build`
5. Point your proxy at 127.0.0.1:3002. The compose file sets `TRUSTED_PROXY=1`, so login
   lockouts and rate limits use the address your proxy reports; keep the port bound to
   127.0.0.1 so nothing else can reach the app and fake that address. Caddy example:

       ghostforge.example.com {
           encode zstd gzip
           reverse_proxy 127.0.0.1:3002
       }

`/api/health` answers `{"ok":true}` when the app is up.

## Update to the latest main
    sudo docker tag ghostforge:latest ghostforge:prev
    git -C ~/ghostforge pull --ff-only
    cd ~/ghostforge-deploy && sudo docker compose up -d --build

## Roll back to the previous build
    sudo docker tag ghostforge:prev ghostforge:latest
    cd ~/ghostforge-deploy && sudo docker compose up -d --no-build
