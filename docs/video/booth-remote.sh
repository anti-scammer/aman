#!/bin/bash
# Put the narration booth on the public internet, for a reader who is not on
# this network.
#
#   ./booth-remote.sh                       walkthrough, port 8099
#   ./booth-remote.sh --spec scenes.deepdive.json --port 9099
#
# Starts the booth and a Cloudflare quick tunnel in front of it, then prints
# the address to send. Ctrl-C stops both.
#
# A quick tunnel needs no Cloudflare account and no domain. It also hands out a
# fresh random hostname every run, so the link is good until this script is
# stopped and no longer afterwards: send it when the reader is ready, not the
# day before.
#
# Why the tunnel rather than just opening a port: a browser refuses a page the
# microphone unless the page is a secure context, so the booth has to be on
# https. The tunnel terminates a real certificate, which is also why the origin
# here stays plain http and nobody has to click past a self-signed warning.
set -u

PORT=8099
SPEC=""
while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --spec) SPEC="--spec $2"; shift 2 ;;
    *) echo "unknown argument: $1"; exit 2 ;;
  esac
done

command -v cloudflared >/dev/null || {
  echo "cloudflared is not installed. brew install cloudflared"; exit 1; }

BOOTH_LOG=$(mktemp -t aman-booth)
TUNNEL_LOG=$(mktemp -t aman-tunnel)
BOOTH_PID=""
TUNNEL_PID=""

cleanup() {
  echo
  echo "stopping"
  [ -n "$TUNNEL_PID" ] && kill "$TUNNEL_PID" 2>/dev/null
  [ -n "$BOOTH_PID" ] && kill "$BOOTH_PID" 2>/dev/null
  exit 0
}
trap cleanup INT TERM

echo "starting the booth on :$PORT"
# shellcheck disable=SC2086
node "$(dirname "$0")/booth.mjs" --port "$PORT" $SPEC > "$BOOTH_LOG" 2>&1 &
BOOTH_PID=$!

for _ in $(seq 1 40); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break
  sleep 0.5
done
curl -s -o /dev/null "http://127.0.0.1:$PORT/" || {
  echo "the booth did not come up:"; sed 's/^/  /' "$BOOTH_LOG"; cleanup; }
grep -E "^booth:" "$BOOTH_LOG" | sed 's/^/  /'

echo "opening the tunnel"

# Two providers, because one of them is unreliable from here.
#
# Cloudflare first: it is the better tunnel, and cloudflared is already
# installed. But provisioning a quick tunnel is a POST to
# api.trycloudflare.com, and on this network that request times out
# unpredictably. It has succeeded first time and it has failed four times in a
# row within the same hour. cloudflared exits rather than retrying, so the
# retry is here.
#
# Then localhost.run over ssh, which needs no account and no client, and which
# has not failed here. It is the fallback rather than the default only because
# the address it hands out is longer-lived than the session and Cloudflare's
# is not.
#
# --protocol http2 on the Cloudflare attempt: it prefers QUIC over UDP 7844,
# which this network drops, and then runs degraded.
URL=""
TUNNEL_KIND=""

for attempt in 1 2 3 4; do
  cloudflared tunnel --url "http://localhost:$PORT" --protocol http2 > "$TUNNEL_LOG" 2>&1 &
  TUNNEL_PID=$!
  for _ in $(seq 1 45); do
    # api.trycloudflare.com is named in the log before the tunnel is; it is the
    # endpoint that hands them out, not one.
    URL=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" "$TUNNEL_LOG" \
          | grep -v '^https://api\.' | head -1)
    [ -n "$URL" ] && break
    kill -0 "$TUNNEL_PID" 2>/dev/null || break
    sleep 1
  done
  [ -n "$URL" ] && { TUNNEL_KIND="cloudflare"; break; }
  echo "  cloudflare attempt $attempt did not get a tunnel"
  kill "$TUNNEL_PID" 2>/dev/null
  sleep 2
done

if [ -z "$URL" ]; then
  echo "  falling back to localhost.run"
  # No -N: the URL arrives in the login banner, which -N suppresses.
  ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      -o ServerAliveInterval=30 -R "80:localhost:$PORT" nokey@localhost.run \
      > "$TUNNEL_LOG" 2>&1 &
  TUNNEL_PID=$!
  for _ in $(seq 1 40); do
    URL=$(sed 's/\x1b\[[0-9;]*m//g' "$TUNNEL_LOG" \
          | grep -oE "https://[a-z0-9]+\.lhr\.life" | head -1)
    [ -n "$URL" ] && break
    kill -0 "$TUNNEL_PID" 2>/dev/null || break
    sleep 1
  done
  [ -n "$URL" ] && TUNNEL_KIND="localhost.run"
fi

[ -z "$URL" ] && {
  echo "neither provider gave a tunnel. The last log said:"
  sed 's/\x1b\[[0-9;]*m//g' "$TUNNEL_LOG" | grep -iE "failed|error|denied" | tail -3 \
    | cut -c1-160 | sed 's/^/  /'
  cleanup; }

echo "  via $TUNNEL_KIND"

# The hostname is registered a moment before it resolves everywhere, so the
# address is checked rather than announced and hoped for.
echo "  $URL"
echo -n "  checking it answers"
CODE=000
for _ in $(seq 1 30); do
  # No `|| echo 000`: curl already writes 000 on failure, so the fallback
  # concatenated and printed "000000".
  CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$URL/")
  [ "$CODE" = "200" ] && break
  echo -n "."
  sleep 3
done
echo

if [ "$CODE" = "200" ]; then
  echo
  echo "  Send this:  $URL"
  echo
  echo "  They open it, pick a scene, and record a sentence at a time."
  echo "  Clips arrive here, in build/*/audio-human/."
else
  echo "  it is not answering from this machine (last status $CODE)."
  echo "  That is often local DNS rather than the tunnel. Your colleagues are on"
  echo "  other networks and are unaffected, so send it and ask them:"
  echo "    $URL"
  echo "  To rule the tunnel in or out from here:"
  echo "    curl -o /dev/null -w '%{http_code}\n' --resolve ${URL#https://}:443:\$(dig +short ${URL#https://} | head -1) $URL/"
fi
echo
echo "Ctrl-C to stop both."
wait $BOOTH_PID
