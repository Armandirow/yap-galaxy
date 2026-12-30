#!/bin/sh
# Builds HEAD on bamboo-docker and swaps the v2 stack to it. Deletes nothing; v1 is not touched.
set -eu
cd "$(dirname "$0")/.."
sha=$(git rev-parse --short HEAD)
ssh bamboo-docker "mkdir -p ~/stacks/constellation-loom-v2/data ~/stacks/constellation-loom-v2/src-$sha && cp ~/stacks/constellation-loom/Dockerfile ~/stacks/constellation-loom-v2/Dockerfile.base"
git archive HEAD | ssh bamboo-docker "tar xf - -C ~/stacks/constellation-loom-v2/src-$sha"
ssh bamboo-docker "cd ~/stacks/constellation-loom-v2 && cp Dockerfile.base Dockerfile && cat > compose.next.yaml <<YAML
services:
  constellation-loom-v2:
    build:
      context: ./src-$sha
      dockerfile: ../Dockerfile
    image: constellation-loom:$sha
    restart: unless-stopped
    environment:
      DB_PATH: /data/loom.db
    volumes:
      - ./data:/data
    ports:
      - \"192.168.1.201:8789:8788\"
YAML
docker compose -f compose.next.yaml config -q && docker compose -f compose.next.yaml build -q && cp compose.next.yaml compose.yaml && docker compose up -d && sleep 3 && docker compose ps && docker compose logs --tail=15"
sleep 2
curl -fsS -m 10 http://192.168.1.201:8789/ | grep -o '<title>.*</title>'
curl -fsS -m 10 -X POST http://192.168.1.201:8789/api/rooms; echo
curl -fsS -m 10 -o /dev/null -w 'v1 %{http_code}\n' http://192.168.1.201:8788/
ssh bamboo-docker "sed -i '/^| constellation-loom-v2 /s#.*#| constellation-loom-v2 | 8789 | constellation-loom:$sha (construite sur la VM depuis ./src-$sha, node:24.24.0-slim) | ./data (loom.db) | actif | $(date +%F) |#' ~/stacks/INVENTORY.md"
echo "live: $sha"
