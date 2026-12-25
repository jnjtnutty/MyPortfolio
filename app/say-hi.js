'use client';

// "Say hi" makes the hero character wave (SB-11). It stays hidden until the
// 3D character is live, because the still image cannot wave. The character
// ignores presses while a wave is playing, so gestures never stack.

import { useEffect, useState } from 'react';

export default function SayHi() {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const show = () => setLive(true);
    window.addEventListener('character:ready', show);
    return () => window.removeEventListener('character:ready', show);
  }, []);
  return (
    <button type="button" className="say-hi" hidden={!live}
      onClick={() => window.dispatchEvent(new Event('character:wave'))}>
      Say hi
    </button>
  );
}
