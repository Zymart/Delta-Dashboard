import { useEffect, useState } from 'react';

export default function SplashScreen({ dataReady, onDone }) {
  const [videoDone, setVideoDone] = useState(false);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    // Safety watchdog so the splash never blocks if autoplay is disabled or slow
    const timer = setTimeout(() => setVideoDone(true), 4600);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!videoDone || !dataReady) return;
    setFading(true);
    const doneTimer = setTimeout(() => onDone?.(), 420);
    return () => clearTimeout(doneTimer);
  }, [videoDone, dataReady, onDone]);

  return (
    <div
      role="status"
      aria-label="Loading ReLife"
      onClick={() => setVideoDone(true)}
      className={`fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-black transition-opacity duration-400 ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <video
        src="/relife-intro.mp4"
        autoPlay
        muted
        playsInline
        preload="auto"
        onEnded={() => setVideoDone(true)}
        onError={() => setVideoDone(true)}
        className="h-auto max-h-screen w-full max-w-4xl object-contain"
      />
      <span className="sr-only">Loading ReLife Console...</span>
    </div>
  );
}
