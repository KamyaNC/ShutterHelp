const LABELS = { listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' };

// Three small marks that show what the assistant is doing. No captions.
export default function AssistantState({ state }) {
  return (
    <div className={`ai-state${state ? ` ai-${state}` : ''}`} role="img" aria-label={state ? LABELS[state] : undefined} aria-hidden={!state}>
      <i />
      <i />
      <i />
    </div>
  );
}
