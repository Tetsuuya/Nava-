import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useAttempt } from '../hooks.ts';
import { goTo } from '../lib/attempt.ts';

/** One box for every code. It finds out by itself if it is for a note or an organization. */
export function CodeForm({ label, action = 'Open' }: { label: string; action?: string }) {
  const id = useId();
  const [value, setValue] = useState('');
  const { busy, problem, attempt } = useAttempt();

  function submit(event: FormEvent) {
    event.preventDefault();
    attempt(async () => {
      const message = await goTo(value);
      if (!message) setValue('');
      return message;
    });
  }

  return (
    <form className="line-form" onSubmit={submit}>
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          id={id}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="4827 1936"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={`${id}-problem`}
          aria-invalid={!!problem}
        />
        <button type="submit">{busy ? 'Opening…' : action}</button>
      </div>
      <p id={`${id}-problem`} role="alert">
        {problem}
      </p>
    </form>
  );
}
