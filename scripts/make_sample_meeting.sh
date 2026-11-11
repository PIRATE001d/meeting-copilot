#!/usr/bin/env bash
# Generates samples/sample_meeting.wav: a short scripted meeting with three different macOS voices.
# Usage: scripts/make_sample_meeting.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p samples/.parts
rm -f samples/.parts/*
i=0
line() { # voice, text
  i=$((i+1)); f=$(printf "samples/.parts/%03d.aiff" $i)
  say -v "$1" -o "$f" "$2"
}
A="Daniel"; M="Fred"; Y="Albert"
line "$A" "Okay everyone, let's start. This is Ahmed. Today we plan the authentication work for the mobile app."
line "$A" "We need to implement authentication."
line "$M" "I think Google login would be better than email and password."
line "$A" "Agreed. Let's include Google authentication in the next release."
line "$Y" "This is Youssef. I can handle the backend."
line "$A" "Mohamed, can you handle the authentication API?"
line "$M" "Sure, I will do it."
line "$A" "Someone needs to investigate the checkout bug. Customers are seeing errors at payment."
line "$A" "Youssef should finish the Stripe integration by Friday. This is high priority."
line "$A" "I will send the report tomorrow."
line "$M" "Should we also support Apple login?"
line "$A" "Good question. Let's discuss that next week."
ls samples/.parts/*.aiff | sed "s/^/file '..\//; s/$/'/" | sed "s|'../samples/|'|" > samples/.parts/list.txt
(cd samples/.parts && for f in *.aiff; do echo "file '$f'"; echo "file 'gap.aiff'"; done > list.txt)
ffmpeg -y -hide_banner -loglevel error -f lavfi -i anullsrc=r=22050:cl=mono -t 0.6 samples/.parts/gap.aiff
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i samples/.parts/list.txt -ar 16000 -ac 1 samples/sample_meeting.wav
rm -rf samples/.parts
echo "wrote samples/sample_meeting.wav"
