# Makes the light web versions from "Plavio Motion Videos/Site videos/full" (which is only read, never changed).
#   web/      720p with sound, played when a visitor clicks a film (uploaded to R2)
#   preview/  small silent copies for autoplay (uploaded to R2)
cd "${SITE_VIDEOS_DIR:-$(dirname "$0")/../../Plavio Motion Videos/Site videos}" && mkdir -p web preview || exit 1
one() { n=$1; case $n in *mobile) S="720:1280";; *) S="1280:720";; esac
  ffmpeg -nostdin -v error -y -i "full/$n.mp4" -map 0:v:0 -map 0:a:0? -vf "scale=$S:flags=lanczos,fps=30" -c:v libx264 -profile:v high -pix_fmt yuv420p -preset slow -crf 27 -maxrate 1500k -bufsize 3000k -g 60 -c:a aac -b:a 96k -movflags +faststart "web/$n.mp4"; }
prev() { case $2 in *mobile) S="360:640";; *) S="854:480";; esac
  ffmpeg -nostdin -v error -y -i "full/$1.mp4" -an -vf "scale=$S:flags=lanczos,fps=30" -c:v libx264 -profile:v high -pix_fmt yuv420p -preset slow -crf 30 -maxrate 700k -bufsize 1400k -g 60 -movflags +faststart "preview/$2.mp4"; }
export -f one prev
{ for f in full/*-desktop.mp4 full/*-mobile.mp4; do echo "one $(basename "$f" .mp4)"; done
  for p in inngest-desktop:inngest sprinto-desktop:sprinto qstash-desktop:qstash orb-desktop:orb flagsmith-hook1-desktop:flagsmith tinybird-desktop:tinybird jam-mobile:jam-mobile qstash-mobile:qstash-mobile knock-mobile:knock-mobile argos-ci-mobile:argos-mobile infisical-mobile:infisical-mobile; do echo "prev ${p%%:*} ${p##*:}"; done
} | xargs -P 3 -I{} bash -c '{}'
echo done; du -ch web/*.mp4 | tail -1; du -ch preview/*.mp4 | tail -1
