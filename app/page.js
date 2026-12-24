import Image from "next/image";
import portrait from "../character/public/pattaraporn-still.png";

export default function Home() {
  return (
    <>
      <header>
        <b>Pattaraporn.</b>
        <nav aria-label="Main"><a href="#info">Info</a></nav>
      </header>
      <main>
        <section className="hero" aria-labelledby="name">
          <div>
            <h1 id="name">Pattaraporn<br />Punya.</h1>
            <p className="role">Android developer</p>
            <button type="button" hidden>Say hi</button>
          </div>
          <div className="character-stage">
            <Image src={portrait} alt="Pattaraporn’s character" fill preload
              sizes="(max-width: 760px) 100vw, 52vw" />
          </div>
          <a className="scroll-cue" href="#info">Scroll <span aria-hidden="true">↓</span></a>
        </section>
        {/* Phase 2: insert the Work section here. */}
        <section className="info" aria-labelledby="info">
          <div>
            <h2 id="info" tabIndex={-1}>Info</h2>
            <p>Software engineer specializing in Android, with a background in robotics and VR.</p>
          </div>
        </section>
      </main>
      <footer>3D characters based on models generated with Meshy (meshy.ai), CC BY 4.0. Modified.</footer>
    </>
  );
}
