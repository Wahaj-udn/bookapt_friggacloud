export function FlashMessages({ messages = [] }) {
  if (!messages || messages.length === 0) return null;
  return (
    <>
      {messages.map((m, idx) => (
        <div key={idx} className={`flash flash-${m.category || 'info'}`}>
          {m.text}
        </div>
      ))}
    </>
  );
}

export default FlashMessages;

