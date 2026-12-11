import React from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

// Links from the AI open in a new tab and can't access this page (rel=noopener)
const markdownComponents = {
  a: (props) => {
    const { node: _node, ...rest } = props; // `node` is react-markdown's AST node, not an HTML attribute
    return <a {...rest} target="_blank" rel="noopener noreferrer" />;
  },
};

export const TypingDots = () => (
  <span className='inline-flex gap-1 items-center h-4' aria-label='Alison is typing'>
    <span className='w-1.5 h-1.5 rounded-full bg-white/70 animate-bounce [animation-delay:-0.3s]'></span>
    <span className='w-1.5 h-1.5 rounded-full bg-white/70 animate-bounce [animation-delay:-0.15s]'></span>
    <span className='w-1.5 h-1.5 rounded-full bg-white/70 animate-bounce'></span>
  </span>
);

// Renders AI text as Markdown. react-markdown never renders raw HTML, so this is XSS-safe.
const AiMessage = ({ text, streaming = false }) => (
  <div className={`ai-markdown ${streaming ? 'is-streaming' : ''}`}>
    {text ? (
      <Markdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{text}</Markdown>
    ) : (
      <TypingDots />
    )}
  </div>
);

export default AiMessage;
