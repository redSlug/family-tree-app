import { useContext, useEffect, useRef } from 'react';
import { startFlow } from '../flowBackground';
import { SettingsContext } from '../settings';

/** The flowing background behind every view. Its speed is the viewer's dial; moving the mouse stirs it only if the viewer turned that on. Nothing is drawn for the plain background. */
export function FlowBackground() {
  const { background, speed, stir } = useContext(SettingsContext);
  const ref = useRef<HTMLCanvasElement>(null);
  const opts = useRef({ speed, interactive: stir });
  opts.current.speed = speed;
  opts.current.interactive = stir;
  useEffect(() => (ref.current ? startFlow(ref.current, opts.current) : undefined), [background]);
  if (background === 'plain') return null;
  return <canvas ref={ref} className="flow-bg" aria-hidden="true" />;
}
