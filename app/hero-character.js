'use client';

// ==============================================================================
// Hero character stage: still image first, then the live 3D (SB-11)
// ==============================================================================
//
// The still image paints immediately (it is what the server sends). The 3D
// canvas loads after it, lies on top fully transparent, and fades in once it
// has drawn a frame that matches the still. Only then does the image go.
// If WebGL or the model fails, the image simply stays.

import { Component, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import portrait from '../character/public/pattaraporn-still.png';

const CharacterCanvas = dynamic(() => import('./character/canvas'), { ssr: false });

// A model that fails to load (offline, blocked, no WebGL) must not take the
// page down with it: drop the canvas and keep the still image.
class KeepStillOnError extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.warn('3D character unavailable, showing the still image.', error); }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function HeroCharacter() {
  const stage = useRef(null);
  const [ready, setReady] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(null);

  // Reduced motion: she still appears in 3D, but in a still pose with no
  // following, running or idle loop (acceptance 5).
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  // Pause rendering while the hero is scrolled away (acceptance 6).
  // TODO(SB-14): when the character moves into Info on scroll, keep
  // rendering wherever she is visible; this observer only watches the hero.
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  // Tell the "Say hi" button it can show, now that something can wave.
  useEffect(() => {
    if (ready) window.dispatchEvent(new Event('character:ready'));
  }, [ready]);

  return (
    <div
      ref={stage}
      className={`character-stage${ready ? ' is-live' : ''}`}
      role="img"
      aria-label="Pattaraporn’s character"
      // A click on her waves, like "Say hi". The button is the keyboard route.
      onClick={() => window.dispatchEvent(new Event('character:wave'))}
    >
      <Image src={portrait} alt="" fill preload sizes="(max-width: 760px) 100vw, 52vw" />
      {reducedMotion !== null && (
        <KeepStillOnError>
          <CharacterCanvas active={onScreen} reducedMotion={reducedMotion} onReady={() => setReady(true)} />
        </KeepStillOnError>
      )}
    </div>
  );
}
