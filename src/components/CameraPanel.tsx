import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, ScanLine, SwitchCamera } from 'lucide-react';
import type { CaptureTarget } from '../types/realtime';

interface Props {
  target: CaptureTarget | null;
  live: boolean;
  onCameraState: (enabled: boolean) => void;
  onFrame: (blob: Blob, target: CaptureTarget | null, signal: AbortSignal) => Promise<void>;
}

function snapshot(video: HTMLVideoElement): Promise<Blob | null> {
  if (!video.videoWidth || !video.videoHeight) return Promise.resolve(null);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

export function CameraPanel({ target, live, onFrame, onCameraState }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream>();
  const mounted = useRef(true);
  const generation = useRef(0);
  const inspection = useRef<AbortController>();
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [error, setError] = useState('');
  const targetLabel = target === 'powered_on' ? 'powered-on screen' : target;

  const stop = useCallback(() => {
    generation.current += 1;
    onCameraState(false);
    inspection.current?.abort();
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = undefined;
    if (video.current) video.current.srcObject = null;
    setActive(false);
    setStarting(false);
    setChecking(false);
    setError('');
  }, [onCameraState]);

  const start = useCallback(async (selectedId?: string) => {
    stop();
    const requestGeneration = generation.current;
    setStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires a supported browser and a secure origin.');
      const constraints = selectedId ? { deviceId: { exact: selectedId } } : { facingMode: { ideal: 'user' } };
      const next = await navigator.mediaDevices.getUserMedia({ video: { ...constraints, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (!mounted.current || requestGeneration !== generation.current) { next.getTracks().forEach((track) => track.stop()); return; }
      stream.current = next;
      if (video.current) { video.current.srcObject = next; await video.current.play(); }
      if (!mounted.current || requestGeneration !== generation.current) return;
      setActive(true);
      onCameraState(true);
      setDeviceId(next.getVideoTracks()[0]?.getSettings().deviceId ?? '');
      const found = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (mounted.current && requestGeneration === generation.current) setDevices(found.filter((item) => item.kind === 'videoinput'));
    } catch (cause) {
      if (mounted.current && requestGeneration === generation.current) {
        stop();
        setError(cause instanceof Error && cause.name === 'NotAllowedError' ? 'Allow camera access in your browser, then select Enable camera.' : cause instanceof Error && cause.name === 'NotReadableError' ? 'The camera may be in use by another app. Close it and select Enable camera.' : cause instanceof Error ? cause.message : 'Unable to start camera.');
      }
    } finally {
      if (mounted.current && requestGeneration === generation.current) setStarting(false);
    }
  }, [stop, onCameraState]);

  useEffect(() => {
    mounted.current = true;
    const timer = live ? setTimeout(() => void start(), 0) : undefined;
    return () => {
      clearTimeout(timer);
      mounted.current = false;
      onCameraState(false);
      generation.current += 1;
      inspection.current?.abort();
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = undefined;
    };
  }, [live, start, onCameraState]);

  const sendFrame = useCallback(async (currentTarget: CaptureTarget | null, controller: AbortController) => {
    if (controller.signal.aborted || !video.current) return;
    if (currentTarget) setChecking(true);
    try {
      const frame = await snapshot(video.current);
      if (!frame || controller.signal.aborted) return;
      await onFrame(frame, currentTarget, controller.signal);
      if (!controller.signal.aborted) setError('');
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Camera frame could not be sent.');
        throw cause;
      }
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  }, [onFrame]);

  useEffect(() => {
    setChecking(false);
    if (!active || !live) return;
    const controller = new AbortController();
    inspection.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      let delay = 1200;
      try { await sendFrame(null, controller); } catch { delay = 5000; }
      if (!controller.signal.aborted) timer = setTimeout(() => void run(), delay);
    };
    timer = setTimeout(() => void run(), 300);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, live, sendFrame]);

  const manualCapture = () => {
    if (!target || !active || checking) return;
    const controller = new AbortController();
    inspection.current = controller;
    void sendFrame(target, controller).catch(() => undefined);
  };

  return <div className="camera-panel">
    <div className="camera-stage">
      <video ref={video} autoPlay muted playsInline className={active ? '' : 'hidden'} />
      {!active && <div className="camera-placeholder"><Camera size={27} strokeWidth={1.5} /><span>Camera preview</span><small>{starting ? 'Waiting for camera permission…' : 'Enable your camera to appear in the call'}</small></div>}
      {active && target && <div className="camera-target" />}
      <div className="camera-live">{active ? <><i /> LIVE CAMERA</> : starting ? 'STARTING CAMERA' : 'CAMERA OFF'}</div>
      {active && target && <div className="camera-instruction">Show the {targetLabel}</div>}
    </div>
    <div className="camera-toolbar">
      {devices.length > 1 && <label className="camera-select"><SwitchCamera size={16} /><span className="sr-only">Select camera</span><select value={deviceId} onChange={(event) => void start(event.target.value)}>{devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}</select></label>}
      <button type="button" className="button subtle" onClick={active || starting ? stop : () => void start(deviceId || undefined)}>{active || starting ? <CameraOff size={16} /> : <Camera size={16} />}{active || starting ? 'Stop camera' : 'Enable camera'}</button>
      {live ? <div className="auto-capture-status" role="status"><ScanLine size={16} />{active ? 'Gemini Live camera stream' : 'Camera preview'}</div> : <button type="button" className="button dark" disabled={!active || !target || checking} onClick={manualCapture}><ScanLine size={16} />{target ? `Ready for ${targetLabel}${target === 'powered_on' ? '' : ' photo'}` : 'No photo requested'}</button>}
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
  </div>;
}
