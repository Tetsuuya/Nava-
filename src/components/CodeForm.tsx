import { useId, useState } from 'react';
import type { FormEvent } from 'react';

interface CodeFormProps {
  label: string;
  /** Resolves with a message when the code did not work. */
  onCode(input: string): Promise<string | null>;
}

/** One field for both kinds of codes: a class and a note. */
export function CodeForm({ label, onCode }: CodeFormProps) {
  const id = useId();
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const message = await onCode(value);
    setProblem(message);
    if (!message) setValue('');
    setBusy(false);
  }

  return (
    <form className="code-form" onSubmit={submit}>
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          id={id}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="mango river 417"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={`${id}-problem`}
          aria-invalid={!!problem}
        />
        <button type="submit">{busy ? 'Opening…' : 'Open'}</button>
      </div>
      <p id={`${id}-problem`} role="alert">
        {problem}
      </p>
    </form>
  );
}
