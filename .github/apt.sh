#!/usr/bin/env bash
# Installs Ubuntu's packages on GitHub's computers. Its servers hang now and then, for longer than a whole job
# may take. So what comes over the network is cut off after a while and tried again. Installing is not cut off.
#   .github/apt.sh ffmpeg libegl1
set -uo pipefail
net=(-o Acquire::Retries=2 -o Acquire::http::Timeout=15 -o Acquire::https::Timeout=15)
for try in 1 2 3; do
  if sudo timeout -k 5 60 apt-get "${net[@]}" update && sudo timeout -k 5 100 apt-get "${net[@]}" install -y --no-install-recommends --download-only "$@"; then
    exec sudo apt-get install -y --no-install-recommends "$@"
  fi
  echo "Ubuntu's servers did not answer in time, try $try of 3."
  sleep 5
done
exit 1
