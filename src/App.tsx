import { useState } from 'react';
import { SupportSession } from './components/SupportSession';

export default function App() {
  const [run, setRun] = useState(0);
  return <SupportSession key={run} onReset={() => setRun((value) => value + 1)} />;
}
