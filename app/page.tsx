import HeroCharacter from "./hero-character";
import Work from "./work";
import Info from "./info";
import SayHi from "./say-hi";

export default function Home() {
  return (
    <>
      <header>
        <b>Pattaraporn.</b>
        <nav aria-label="Main"><a href="#work">Work</a><a href="#info">Info</a></nav>
      </header>
      <main>
        <section className="hero" aria-labelledby="name">
          <div>
            <h1 id="name">Pattaraporn<br />Punya.</h1>
            <p className="role">Android developer</p>
            <SayHi />
          </div>
          <HeroCharacter />
          <a className="scroll-cue" href="#work">Scroll <span aria-hidden="true">↓</span></a>
        </section>
        <Work />
        <Info />
      </main>
    </>
  );
}
