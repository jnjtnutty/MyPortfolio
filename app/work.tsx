"use client";
import { Component } from "react";
import RecordAudio from "./record-audio";
import projects from "../projects.json";
import "./work.css";

const RECORDS = projects
  .filter((p) => p.title && p.media?.cardPoster)
  .map((p, i) => {
    const color = p.color || "#B5D4E9";
    return {
      i,
      id: p.id,
      detail: p.detail,
      media: p.media,
      title: p.title,
      meta: p.place,
      img: p.media.sleeve || "/work/" + p.media.cardPoster,
      href: p.link,
      color,
      vinyl: `linear-gradient(135deg,transparent,${color}), ${color}aa`,
    };
  });
const photos = [
  { name: "climb", tint: "#9CC3DF" },
  { name: "paddle", tint: "#D9C3A0" },
  { name: "panda", tint: "#6A7BA0" },
];
function shuffle<T>(items: T[]) {
  const pool = [...items];
  for (let end = pool.length - 1; end > 0; end--) {
    const index = Math.floor(Math.random() * (end + 1));
    [pool[index], pool[end]] = [pool[end], pool[index]];
  }
  return pool;
}
type Album = typeof RECORDS[number];
type WorkState = {
  sleeves: (Album | typeof photos[number])[];
  open: number | null;
  last: number;
  playing: boolean;
  failed?: boolean;
};
type Nodes = Record<"shelf" | "deck" | "glass" | "close" | "pair" | "info" | "nav" | "disc" | "sleeve", HTMLElement>
  & { stage: HTMLDialogElement; svg: SVGSVGElement };

export default class Work extends Component<{}, WorkState> {
  private busy = false;
  private src: HTMLElement | null = null;
  private initialRoute?: ReturnType<typeof setTimeout>;
  private onSize = () => { if (this.r.glass && this.src) this.lens(); };
  state: WorkState = {
    sleeves: [...RECORDS, ...photos],
    open: null,
    last: 0,
    playing: false,
  };
  audio = new RecordAudio();
  r = {} as Nodes;
  private refs_: Partial<Record<keyof Nodes, (el: Element | null) => void>> = {};
  ref(k: keyof Nodes) {
    return (
      this.refs_[k] ||
      (this.refs_[k] = (el) => {
        if (el) Object.assign(this.r, { [k]: el });
        else delete (this.r as Partial<Nodes>)[k];
      })
    );
  }
  calm() {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  componentDidMount() {
    const [first, ...rest] = shuffle(RECORDS);
    if (first)
      this.setState({
        sleeves: [first, ...shuffle([...rest, ...photos])],
        last: first.i,
      });
    // Let the App Router install its native history integration after hydration.
    this.initialRoute = setTimeout(() => {
      const initial = this.recordFromUrl();
      if (initial && !history.state?.recordPlayer) {
        const shelf = new URL(location.href);
        shelf.searchParams.delete("project");
        shelf.hash = "work";
        history.replaceState(null, "", shelf);
        this.writeRecord(initial, "pushState");
      }
      if (initial) {
        this.r.shelf.scrollIntoView({ behavior: "instant" });
        this.open(initial.i);
      }
    }, 0);
    addEventListener("popstate", this.syncRecord);
    addEventListener("resize", this.onSize);
  }
  componentWillUnmount() {
    this.r.stage
      ?.getAnimations({ subtree: true })
      .forEach((animation) => animation.cancel());
    this.audio.dispose();
    clearTimeout(this.initialRoute);
    removeEventListener("popstate", this.syncRecord);
    removeEventListener("resize", this.onSize);
  }
  // Liquid glass: a displacement map bends the shelf behind the slab, only near its rounded rim.
  lens() {
    const g = this.r.glass,
      svg = this.r.svg;
    if (!g || !svg || !/Chrome\//.test(navigator.userAgent)) return;
    const W = g.offsetWidth,
      H = g.offsetHeight,
      k = 2,
      w = Math.ceil(W / k),
      h = Math.ceil(H / k),
      R = parseFloat(getComputedStyle(g).borderRadius) / k,
      Z = 46 / k;
    if (!W) return;
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const x = cv.getContext("2d")!,
      im = x.createImageData(w, h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const px = i - w / 2 + 0.5,
          py = j - h / 2 + 0.5,
          qx = Math.abs(px) - w / 2 + R,
          qy = Math.abs(py) - h / 2 + R,
          ax = Math.max(qx, 0),
          ay = Math.max(qy, 0),
          l = Math.hypot(ax, ay);
        const d = -(l + Math.min(Math.max(qx, qy), 0) - R);
        let nx, ny;
        if (l > 0) {
          nx = ax / l;
          ny = ay / l;
        } else if (qx > qy) {
          nx = 1;
          ny = 0;
        } else {
          nx = 0;
          ny = 1;
        }
        const t = Math.max(0, 1 - Math.max(d, 0) / Z),
          m = t * t * 127,
          o = (j * w + i) * 4;
        im.data[o] = 128 - Math.sign(px) * nx * m;
        im.data[o + 1] = 128 - Math.sign(py) * ny * m;
        im.data[o + 2] = 128;
        im.data[o + 3] = 255;
      }
    x.putImageData(im, 0, 0);
    const S = "http://www.w3.org/2000/svg",
      mk = (n: string, a: Record<string, string | number>) => {
        const e = document.createElementNS(S, n);
        for (const q in a) e.setAttribute(q, String(a[q]));
        return e;
      };
    const id = "lens" + Date.now(),
      f = mk("filter", {
        id,
        x: 0,
        y: 0,
        width: W,
        height: H,
        filterUnits: "userSpaceOnUse",
        primitiveUnits: "userSpaceOnUse",
        "color-interpolation-filters": "sRGB",
      });
    f.append(
      mk("feImage", {
        href: cv.toDataURL(),
        x: 0,
        y: 0,
        width: W,
        height: H,
        result: "m",
        preserveAspectRatio: "none",
      }),
      mk("feDisplacementMap", {
        in: "SourceGraphic",
        in2: "m",
        scale: 110,
        xChannelSelector: "R",
        yChannelSelector: "G",
      }),
    );
    svg.replaceChildren(f);
    g.style.backdropFilter = `url(#${id}) blur(5px) saturate(1.6)`;
  }
  // Fly the sleeve between its cubby and the centre.
  from() {
    const a =
        this.src && this.src.querySelector(".slv")?.getBoundingClientRect(),
      b = this.r.sleeve.getBoundingClientRect();
    return a
      ? `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width})`
      : "scale(.6)";
  }
  recordFromUrl() {
    const id = new URL(location.href).searchParams.get("project");
    return RECORDS.find((record) => record.id === id);
  }
  writeRecord(record: Album, method: "pushState" | "replaceState") {
    const url = new URL(location.href);
    url.searchParams.set("project", record.id);
    history[method]({ recordPlayer: true }, "", url);
  }
  syncRecord = () => {
    const record = this.recordFromUrl();
    if (this.busy) return;
    if (record && record.i !== this.state.open) this.open(record.i);
    if (!record && this.state.open !== null) this.shut();
  };
  play(i: number) {
    this.audio.play(RECORDS[i].id, () => this.setState({ playing: false, failed: true }));
  }
  open(i: number, playing = false) {
    this.audio.close();
    if (playing) this.play(i);
    this.src = this.r.shelf.querySelector<HTMLElement>(`[data-project="${i}"]`);
    this.setState({ open: i, last: i, playing, failed: false }, () => {
      this.r.stage.showModal();
      this.lens();
      this.r.close.focus({ preventScroll: true });
      if (this.calm()) return;
      const E = "cubic-bezier(.2,.85,.2,1)",
        g = this.r.glass;
      this.r.stage.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 350,
        pseudoElement: "::backdrop",
      });
      const f = this.from();
      this.r.sleeve.animate([{ transform: f }, { transform: "none" }], {
        duration: 650,
        easing: E,
      });
      g.animate(
        [
          { opacity: 0, transform: "scale(.92)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 550, easing: E },
      );
      [this.r.info, this.r.nav, this.r.close].forEach((x) =>
        x.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 350,
          delay: 350,
          fill: "backwards",
        }),
      );
      this.r.disc.animate(
        [
          { transform: "translateX(0)", opacity: 0 },
          { transform: "translateX(0)", opacity: 1, offset: 0.01 },
          { transform: "translateX(52%)", opacity: 1 },
        ],
        { duration: 700, delay: 520, easing: E, fill: "backwards" },
      );
    });
  }
  requestClose() {
    if (!this.busy && this.recordFromUrl()) history.back();
  }
  shut() {
    if (this.busy) return;
    this.audio.close();
    this.setState({ playing: false });
    const done = () => {
      this.busy = false;
      this.r.stage.close();
      const s = this.r.shelf.querySelector<HTMLElement>(
        `[data-project="${this.state.open}"]`,
      );
      this.setState(
        { open: null },
        () => {
          requestAnimationFrame(() => s?.focus({ preventScroll: true }));
          this.syncRecord();
        },
      );
    };
    if (this.calm()) return done();
    this.busy = true;
    this.src = this.r.shelf.querySelector<HTMLElement>(
      `[data-project="${this.state.open}"]`,
    );
    const f = this.from();
    this.r.disc.animate(
      [{ transform: "translateX(52%)" }, { transform: "translateX(0)" }],
      { duration: 260, easing: "ease-in", fill: "forwards" },
    ).onfinish = () => {
      this.r.disc.style.visibility = "hidden";
      this.r.glass.animate(
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "scale(.94)" },
        ],
        { duration: 320, fill: "forwards" },
      );
      [this.r.info, this.r.nav, this.r.close].forEach((x) =>
        x.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 180,
          fill: "forwards",
        }),
      );
      this.r.stage.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 420,
        pseudoElement: "::backdrop",
      });
      this.r.sleeve.animate([{ transform: "none" }, { transform: f }], {
        duration: 420,
        easing: "cubic-bezier(.4,0,.2,1)",
        fill: "forwards",
      }).onfinish = done;
    };
  }
  step(n: number) {
    if (this.busy || this.state.open === null) return;
    const projects = this.state.sleeves.filter((record) => "id" in record);
    const current = projects.findIndex(
      (record) => record.i === this.state.open,
    );
    const i = projects[(current + n + projects.length) % projects.length].i;
    if (this.state.playing) this.play(i);
    this.writeRecord(RECORDS[i], "replaceState");
    this.setState({ open: i, last: i, failed: false }, () => {
      if (this.calm()) return;
      const E = "cubic-bezier(.2,.85,.2,1)";
      this.r.pair.animate(
        [
          { transform: `translateX(${-24 + n * 30}%)`, opacity: 0 },
          { transform: "translateX(-24%)", opacity: 1 },
        ],
        { duration: 420, easing: E },
      );
      this.r.disc.animate(
        [{ transform: "translateX(0)" }, { transform: "translateX(52%)" }],
        { duration: 600, delay: 260, easing: E, fill: "backwards" },
      );
    });
  }
  renderVals() {
    const { open, last, playing } = this.state,
      cur = RECORDS[open ?? last];
    return {
      records: RECORDS.map((r) => ({
        ...r,
        vis: open === r.i ? "hidden" as const : "visible" as const,
        pick: () => {
          this.writeRecord(r, "pushState");
          this.open(r.i, true);
        },
      })),
      cur,
      last: RECORDS[last],
      isOpen: open !== null,
      counter: `${this.state.sleeves.filter((record) => "id" in record).findIndex((record) => record.i === cur.i) + 1} / ${RECORDS.length}`,
      spinClass: "spin",
      playState: playing ? "running" : "paused",
      playLabel: playing ? "Pause" : "Play",
      toggle: () => {
        if (this.busy) return;
        if (playing) this.audio.pause();
        else if (open !== null) this.play(open);
        this.setState({ playing: !playing, failed: false });
      },
      close: () => this.requestClose(),
      prev: () => this.step(-1),
      next: () => this.step(1),
      backdrop: (e: React.MouseEvent) => {
        if (e.target === e.currentTarget) this.requestClose();
      },
      onKey: (e: React.KeyboardEvent) => {
        if (e.key === "Tab" && e.shiftKey && e.target === this.r.close) {
          e.preventDefault();
          const story = this.r.stage.querySelector(".record-story")!;
          (story.querySelector("a") || story.querySelector("video") || this.r.nav.querySelector<HTMLButtonElement>("button:last-of-type"))?.focus();
          return;
        }
        if (e.target instanceof Element && e.target.closest("video")) return;
        if (e.key === "ArrowLeft") this.step(-1);
        else if (e.key === "ArrowRight") this.step(1);
      },
      onMove: (e: React.MouseEvent<HTMLElement>) => {
        const b = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", e.clientX - b.left + "px");
        e.currentTarget.style.setProperty("--my", e.clientY - b.top + "px");
      },
      shelfRef: this.ref("shelf"),
      svgRef: this.ref("svg"),
      deckRef: this.ref("deck"),
      glassRef: this.ref("glass"),
      closeRef: this.ref("close"),
      pairRef: this.ref("pair"),
      infoRef: this.ref("info"),
      navRef: this.ref("nav"),
      discRef: this.ref("disc"),
      sleeveRef: this.ref("sleeve"),
    };
  }
  render() {
    if (!RECORDS.length)
      return (
        <section id="work">
          <h2>Work</h2>
          <span className="work-seat" />
        </section>
      );
    const {
      records,
      cur,
      last,
      isOpen,
      counter,
      spinClass,
      playState,
      playLabel,
      toggle,
      close,
      prev,
      next,
      backdrop,
      onKey,
      onMove,
      shelfRef,
      svgRef,
      deckRef,
      glassRef,
      closeRef,
      pairRef,
      infoRef,
      navRef,
      discRef,
      sleeveRef,
    } = this.renderVals();

    return (
      <section id="work" aria-labelledby="work-title">
        <div className="shelf" ref={shelfRef}>
          <h2 id="work-title">Work</h2>
          <div className="recs">
            {this.state.sleeves.map((sleeve, slot) => {
              const order = slot < 3 ? slot : slot + 2;
              if ("name" in sleeve)
                return (
                  <div key={sleeve.name} aria-hidden="true" style={{ order }}>
                    <div className="top">
                      <div
                        className="photo-sleeve"
                        style={{ "--tint": sleeve.tint } as React.CSSProperties}
                      >
                        <img
                          src={"/sleeves/" + sleeve.name + ".webp"}
                          width="560"
                          height="560"
                          alt=""
                          loading="lazy"
                        />
                        <span>Pattaraporn.</span>
                      </div>
                    </div>
                    <div className="caption" />
                  </div>
                );
              const r = records[sleeve.i];
              return (
                <button
                  key={r.id}
                  data-project={r.i}
                  style={{ order }}
                  type="button"
                  className="rec"
                  onClick={r.pick}
                  aria-label={"Open " + r.title}
                >
                  <span className="top">
                    <span className="slv" style={{ visibility: r.vis }}>
                      <span className="peek" style={{ "--record": r.color } as React.CSSProperties} />
                      <img className="cov" loading="lazy" src={r.img} alt="" />
                    </span>
                  </span>
                  <span className="caption">{r.title}</span>
                </button>
              );
            })}
            <div className="stand" aria-hidden="true">
              <div className="top">
                <div className="box">
                  <div className="work-seat">
                    <img
                      className="shelf-husky"
                      alt=""
                      src="/sleeves/husky.webp"
                    />
                    <span className="shelf-balloon">
                      <img alt="" src="/sleeves/fish.webp" />
                    </span>
                  </div>
                </div>
              </div>
              <div className="caption" />
            </div>
            <div className="cell turntable" style={{ order: 4 }}>
              <div className="top">
                <div className="box">
                  <svg
                    role="img"
                    aria-label="Turntable holding the last record you opened"
                    viewBox="0 0 100 100"
                    style={{
                      position: "absolute",
                      inset: "0",
                      width: "100%",
                      height: "100%",
                    }}
                  >
                    <rect
                      width="100"
                      height="100"
                      rx="12"
                      fill="#b5d4e9"
                    ></rect>
                    <circle cx="44" cy="52" r="36" fill="#1c2b4a"></circle>
                    <circle
                      cx="44"
                      cy="52"
                      r="27"
                      fill="none"
                      stroke="#f6efe4"
                      strokeOpacity=".25"
                      strokeWidth=".7"
                    ></circle>
                    <circle
                      cx="44"
                      cy="52"
                      r="20"
                      fill="none"
                      stroke="#f6efe4"
                      strokeOpacity=".25"
                      strokeWidth=".7"
                    ></circle>
                    <circle cx="44" cy="52" r="12" fill={last.color}></circle>
                    <circle cx="44" cy="52" r="1.8" fill="#f6efe4"></circle>
                    <path
                      d="M87 16V58L70 72"
                      fill="none"
                      stroke="#f6efe4"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    ></path>
                    <circle cx="87" cy="16" r="6.5" fill="#f6efe4"></circle>
                    <circle cx="87" cy="86" r="4.5" fill="#f05c3c"></circle>
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>
        {isOpen && (
          <dialog
            className="stage"
            ref={this.ref("stage")}
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
            aria-label={cur.title}
            onKeyDown={onKey}
            onClick={backdrop}
          >
            <svg ref={svgRef} width="0" height="0" aria-hidden="true" />
            <div className="deck" ref={deckRef}>
              <div
                className="slab"
                onPointerMove={onMove}
                style={{
                  position: "relative",
                  padding: "32px 36px 28px",
                  color: "#1c2b4a",
                }}
              >
                <div className="glass" ref={glassRef}>
                  <div className="shine"></div>
                </div>
                <button
                  className="btn round"
                  type="button"
                  ref={closeRef}
                  onClick={close}
                  aria-label="Put the record back"
                  style={{
                    position: "absolute",
                    top: "20px",
                    right: "20px",
                    zIndex: "3",
                  }}
                >
                  <svg
                    aria-hidden="true"
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                  >
                    <path
                      d="M3 3L15 15M15 3L3 15"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    ></path>
                  </svg>
                </button>
                <div
                  style={{
                    position: "relative",
                    zIndex: "2",
                    height: "var(--s)",
                    display: "flex",
                    justifyContent: "center",
                  }}
                >
                  <div
                    ref={pairRef}
                    style={{
                      position: "relative",
                      width: "var(--s)",
                      height: "var(--s)",
                      transform: "translateX(-24%)",
                    }}
                  >
                    <div
                      ref={discRef}
                      style={{
                        position: "absolute",
                        inset: "3%",
                        transform: "translateX(52%)",
                      }}
                    >
                      <div
                        className={spinClass}
                        style={{
                          position: "absolute",
                          inset: "0",
                          borderRadius: "50%",
                          animationPlayState: playState,
                          background: `radial-gradient(circle, transparent 0 17%, rgba(12,18,34,.35) 17.5% 18.5%, transparent 19%), repeating-radial-gradient(circle, rgba(8,14,30,.3) 0 1px, transparent 1.6px 4px), ${cur.vinyl}`,
                        }}
                      >
                        <div
                          style={{
                            position: "absolute",
                            inset: "33%",
                            borderRadius: "50%",
                            background: cur.color,
                            display: "flex",
                            justifyContent: "center",
                          }}
                        >
                          <i
                            style={{
                              width: "34%",
                              height: "7%",
                              marginTop: "18%",
                              borderRadius: "4px",
                              background: "#1c2b4a",
                            }}
                          ></i>
                        </div>
                        <div
                          style={{
                            position: "absolute",
                            inset: "48.4%",
                            borderRadius: "50%",
                            background: "#f6efe4",
                          }}
                        ></div>
                      </div>
                      <div
                        style={{
                          position: "absolute",
                          inset: "0",
                          borderRadius: "50%",
                          pointerEvents: "none",
                          background:
                            "conic-gradient(from 20deg, transparent 0 6%, rgba(255,255,255,.5) 11%, transparent 17% 52%, rgba(255,255,255,.38) 60%, transparent 67%)",
                          boxShadow:
                            "inset 0 0 0 1.5px rgba(255,255,255,.55), inset 0 0 22px rgba(255,255,255,.28), 0 12px 28px rgba(28,43,74,.22)",
                        }}
                      ></div>
                    </div>
                    <div
                      ref={sleeveRef}
                      style={{
                        position: "absolute",
                        inset: "0",
                        transformOrigin: "0 0",
                      }}
                    >
                      <img className="cov" src={cur.img} alt="" />
                    </div>
                  </div>
                </div>
                <div
                  ref={infoRef}
                  style={{
                    position: "relative",
                    marginTop: "28px",
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "flex-end",
                    justifyContent: "space-between",
                    gap: "16px 24px",
                  }}
                >
                  <div>
                    <h2
                      className="ttl"
                      style={{
                        margin: "0 0 8px",
                        font: "400 60px/1 'Bricolage Grotesque', 'Trebuchet MS', sans-serif",
                      }}
                    >
                      {cur.title}
                    </h2>
                    <p
                      style={{
                        margin: "0",
                        fontSize: "16px",
                        letterSpacing: ".06em",
                        textTransform: "uppercase",
                      }}
                    >
                      {cur.meta}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "12px" }}>
                    <button
                      className="btn"
                      type="button"
                      aria-label={playLabel + " " + cur.title + " music"}
                      onClick={toggle}
                      style={{ width: "92px" }}
                    >
                      {playLabel}
                    </button>
                    {this.state.failed && <span role="status">Music unavailable. Press Play to retry.</span>}
                  </div>
                </div>
              </div>
              <div
                ref={navRef}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  marginTop: "18px",
                  color: "#1c2b4a",
                }}
              >
                <button
                  className="btn round"
                  type="button"
                  onClick={prev}
                  aria-label="Previous record"
                >
                  <svg
                    aria-hidden="true"
                    width="24"
                    height="14"
                    viewBox="0 0 24 14"
                  >
                    <path
                      d="M23 7H2M7 2L2 7L7 12"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    ></path>
                  </svg>
                </button>
                <button
                  className="btn round"
                  type="button"
                  onClick={next}
                  aria-label="Next record"
                >
                  <svg
                    aria-hidden="true"
                    width="24"
                    height="14"
                    viewBox="0 0 24 14"
                  >
                    <path
                      d="M1 7H22M17 2L22 7L17 12"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    ></path>
                  </svg>
                </button>
                <span aria-live="polite" style={{ fontSize: "18px" }}>
                  {counter}
                </span>
              </div>
              <article className="record-story" key={cur.id} aria-label={cur.title + " project story"}>
                <h3>The situation</h3>
                <p>{cur.detail.situation}</p>
                <h3>What I built</h3>
                <ul>{cur.detail.built.map((item) => <li key={item}>{item}</li>)}</ul>
                <h3>See it work</h3>
                <p>{cur.detail.seeItWork}</p>
                {cur.media.detail && (
                  <video controls playsInline preload="none"
                    aria-label={cur.title + " walkthrough"}
                    poster={"/work/" + cur.media.detailPoster}
                    src={"/work/" + cur.media.detail} />
                )}
                {cur.href && <a href={cur.href}>Visit {cur.title}</a>}
                <h3>Built with</h3>
                <ul>{cur.detail.builtWith.map((item) => <li key={item}>{item}</li>)}</ul>
              </article>
              <span tabIndex={0} onFocus={() => this.r.close.focus()} />
            </div>
          </dialog>
        )}
      </section>
    );
  }
}
