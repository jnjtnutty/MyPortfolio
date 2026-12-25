"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import projects from "../projects.json";
import CardMedia from "./card-media";
import "./work.css";

gsap.registerPlugin(ScrollTrigger);

export default function Work() {
  const section = useRef(null);
  const track = useRef(null);
  const navigate = useRef(null);
  const [active, setActive] = useState(0);
  const [reduced, setReduced] = useState(true);
  const last = projects.length - 1;

  useEffect(() => {
    const media = gsap.matchMedia();
    const row = track.current;
    const root = section.current;
    const step = () => row.children[1]?.offsetLeft - row.children[0].offsetLeft || 1;
    media.add({
      desktop: "(min-width: 761px) and (min-height: 500px)",
      reduce: "(prefers-reduced-motion: reduce)",
      all: "all",
    }, ({ conditions }) => {
      setActive(0);
      setReduced(conditions.reduce);
      if (conditions.reduce || last < 1) return;
      const desktop = conditions.desktop;
      root.dataset.mode = desktop ? "pinned" : "swipe";
      const tween = desktop && gsap.to(row, {
        x: () => -step() * last, ease: "none",
        scrollTrigger: {
          trigger: root, start: "top top", end: "bottom bottom", scrub: true,
          invalidateOnRefresh: true,
          onUpdate: self => setActive(Math.round(self.progress * last)),
        },
      });
      const update = () => setActive(Math.min(last, Math.max(0, Math.round(row.scrollLeft / step()))));
      if (!desktop) row.addEventListener("scroll", update, { passive: true });
      navigate.current = index => {
        if (desktop) {
          const { start, end } = tween.scrollTrigger;
          window.scrollTo(0, start + (end - start) * index / last);
        } else row.scrollLeft = step() * index;
      };
      ScrollTrigger.refresh();
      return () => {
        navigate.current = null;
        row.removeEventListener("scroll", update);
        delete root.dataset.mode;
        row.scrollLeft = 0;
      };
    });
    return () => media.revert();
  }, [last]);

  function move(delta) {
    navigate.current?.(Math.min(last, Math.max(0, active + delta)));
  }

  return <section id="work" ref={section} aria-labelledby="work-title"
    style={{ "--work-height": (projects.length * 60 + 40) + "svh" }}
    onKeyDown={event => {
      if (!navigate.current || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1);
    }}>
    <div className="work-panel">
      <div className="work-heading"><h2 id="work-title">Work</h2><span className="work-seat" /></div>
      <div className="work-row" ref={track} tabIndex={0} aria-label="Projects" role="group">
        {projects.map((project, i) => <article key={project.id} data-active={active === i}>
          <CardMedia project={project} active={active === i} reduced={reduced} select={() => setActive(i)} />
          <div className="work-caption"><h3>{project.title}</h3><p>{project.place}</p></div>
        </article>)}
      </div>
      <div className="work-controls">
        <button aria-label="Previous project" disabled={active === 0} onClick={() => move(-1)}>←</button>
        <button aria-label="Next project" disabled={active === last} onClick={() => move(1)}>→</button>
        <output aria-live="polite">{active + 1} / {projects.length}</output>
      </div>
    </div>
  </section>;
}
