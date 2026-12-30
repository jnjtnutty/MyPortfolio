import { useEffect, useRef, useState } from "react";

export default function CardMedia({ project, active, reduced, select }: { project: typeof import("../projects.json")[number]; active: boolean; reduced: boolean; select: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const resumeTime = useRef(0);
  const [visible, setVisible] = useState(false);
  const [intent, setIntent] = useState("auto");
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const { media, alt, title } = project;
  const url = (path: string) => "/work/" + path;

  useEffect(() => {
    let inView = false;
    const update = () => setVisible(inView && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      update();
    });
    observer.observe(frame.current!);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  useEffect(() => {
    if (!active) setIntent("auto");
  }, [active]);

  const requested = intent === "play" || (intent === "auto" && !reduced);
  const playable = active && visible && requested;
  const showVideo = playable && media.card && !failed;
  const showGif = playable && failed && media.cardGif;
  useEffect(() => {
    if (!showVideo) return;
    const player = video.current!;
    let current = true;
    if (resumeTime.current) player.currentTime = resumeTime.current;
    player.play().catch(() => {
      if (current) setIntent("pause");
    });
    return () => {
      current = false;
      resumeTime.current = player.currentTime;
      player.pause();
      setPlaying(false);
    };
  }, [showVideo]);

  const running = playing || showGif;
  return <div ref={frame} className="work-media">
    <img src={url(showGif || media.cardPoster)} alt={alt} loading="lazy" />
    {showVideo && <video ref={video} muted loop playsInline src={url(media.card)}
      poster={url(media.cardPoster)} aria-hidden="true"
      onPlaying={() => setPlaying(true)} onError={() => {
        setFailed(true);
        setIntent("pause");
      }} />}
    {media.card && (active || reduced) && <button type="button"
      aria-label={`${running ? "Pause" : "Play"} ${title} preview`}
      onClick={() => {
        if (!active) select();
        if (failed && !media.cardGif) setFailed(false);
        setIntent(running ? "pause" : "play");
      }}>{running ? "Pause" : "Play"}</button>}
  </div>;
}
