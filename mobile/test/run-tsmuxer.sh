#!/bin/sh
# Vérifie TsMuxer avec ffmpeg : crée 5 s d'image H.264 + son AAC, les multiplexe, puis relit le résultat. Attendu : 150 images, aucune erreur.
set -e
D=$(mktemp -d); H=$(cd "$(dirname "$0")/.." && pwd)
ffmpeg -loglevel error -y -f lavfi -i testsrc=size=1280x720:rate=30 -t 5 -c:v libx264 -pix_fmt yuv420p -profile:v baseline -g 30 -bf 0 -bsf:v h264_metadata=aud=insert -f h264 "$D/v.h264"
ffmpeg -loglevel error -y -f lavfi -i sine=frequency=440:sample_rate=44100 -t 5 -c:a aac -ac 1 -b:a 96k -f adts "$D/a.aac"
javac -d "$D/cls" "$H/patch/TsMuxer.java" "$H/test/TsMuxerTest.java"
java -cp "$D/cls" TsMuxerTest "$D/v.h264" "$D/a.aac" "$D/out.ts" 30
ffmpeg -v error -i "$D/out.ts" -f null -
ffprobe -v error -count_frames -select_streams v -show_entries stream=nb_read_frames -of csv=p=0 "$D/out.ts"
