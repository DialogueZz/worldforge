import { useEffect, useRef } from 'react';
import { mountAmbientRadio } from './radio';
import './radio.css';

export default function AmbientRadio() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => mountAmbientRadio(host.current!), []);
  return <div className="ambient-radio" ref={host} />;
}
