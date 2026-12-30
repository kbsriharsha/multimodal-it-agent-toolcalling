import { useEffect, useRef } from 'react';
import type { Message } from '../types/support';

export function Transcript({ messages }: { messages: Message[] }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => { if (container.current) container.current.scrollTop = container.current.scrollHeight; }, [messages]);
  return <div className="transcript" ref={container} aria-live="polite" aria-label="Conversation transcript">
    {messages.map((message) => <div className={`transcript-row ${message.role}`} key={message.id}>
      <div className="transcript-meta"><span>{message.role === 'assistant' ? 'ASSISTANT' : message.role === 'user' ? 'YOU' : 'SYSTEM'}</span><time>{message.time}</time></div>
      <p>{message.text}</p>
    </div>)}
  </div>;
}
